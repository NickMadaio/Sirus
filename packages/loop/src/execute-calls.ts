import {
  SirusError,
  type ChatMessage,
  type ToolCall,
  type TurnEventPayload,
} from '@sirus/contracts'
import { decideCalls, type CallDecision, type DecisionSet } from './approval-flow.js'
import { withMessages, withStats, type LoopState, type TurnContext } from './context.js'
import { REPEAT_WARNING } from './guards.js'
import { labelFor, progressNote, summarizeContent } from './notes.js'
import { redactArguments } from './redact.js'
import type { ResolvedCall } from './resolve-call.js'
import { runTool } from './run-tool.js'
import { modelFacingContent } from './untrusted.js'

export interface ExecutedCalls {
  readonly state: LoopState
  /** The tool messages to send back, in call order. */
  readonly messages: readonly ChatMessage[]
}

interface CallReport {
  readonly events: readonly TurnEventPayload[]
  readonly content: string
  readonly cancelled?: true
}

function toolCall(call: ResolvedCall): ToolCall {
  return { id: call.id, name: call.name, arguments: call.arguments }
}

const MAX_PATHS = 50

/** The file paths a tool reports in `data.paths`, if any, for a compact list on the card. */
function pathsOf(result: { readonly data?: unknown }): { readonly paths?: readonly string[] } {
  const data = result.data
  if (typeof data !== 'object' || data === null || !('paths' in data)) return {}
  const list = data.paths
  if (!Array.isArray(list)) return {}
  const paths = list
    .filter((item): item is string => typeof item === 'string' && item.length <= 1000)
    .slice(0, MAX_PATHS)
  return paths.length === 0 ? {} : { paths }
}

const MAX_LINKS = 50

interface Link {
  readonly url: string
  readonly title?: string
}

function asLink(item: unknown): Link | undefined {
  if (typeof item !== 'object' || item === null) return undefined
  const { url, title } = item as { url?: unknown; title?: unknown }
  if (typeof url !== 'string' || url === '' || url.length > 2000) return undefined
  return typeof title === 'string' && title.trim() !== ''
    ? { url, title: title.trim().slice(0, 300) }
    : { url }
}

/** The pages a tool reports in `data.links` (`{ url, title? }`), for the answer's source list. */
function linksOf(result: { readonly data?: unknown }): { readonly links?: readonly Link[] } {
  const data = result.data
  if (typeof data !== 'object' || data === null || !('links' in data)) return {}
  if (!Array.isArray(data.links)) return {}
  const links = data.links
    .map(asLink)
    .filter((link): link is Link => link !== undefined)
    .slice(0, MAX_LINKS)
  return links.length === 0 ? {} : { links }
}

const SOURCE_ID = /^[a-z0-9-]{1,40}$/

/** The search source a tool reports in `data.provider` (web_search), if any, for a badge on the card. */
function sourceOf(result: { readonly data?: unknown }): { readonly source?: string } {
  const data = result.data
  if (typeof data !== 'object' || data === null || !('provider' in data)) return {}
  const provider = data.provider
  return typeof provider === 'string' && SOURCE_ID.test(provider) ? { source: provider } : {}
}

const TRACE_ERROR_CHARS = 300

/** An error message short enough for a trace line. */
const truncated = (message: string): string =>
  message.length > TRACE_ERROR_CHARS ? `${message.slice(0, TRACE_ERROR_CHARS)}…` : message

function deniedReport(call: ResolvedCall, decision: CallDecision, durationMs: number): CallReport {
  const error = { code: 'policy_denied' as const, message: decision.reason }
  const result = {
    type: 'tool.result' as const,
    callId: call.id,
    status: 'denied' as const,
    summary: decision.reason,
    untrusted: false,
    durationMs,
    error,
  }
  return { events: [result], content: `Not run. ${decision.reason}` }
}

async function runAllowed(
  ctx: TurnContext,
  call: ResolvedCall,
  decision: CallDecision,
  warn: boolean,
): Promise<CallReport> {
  const started = ctx.deps.clock.now()
  const run = await runTool({
    tool: call.tool,
    input: call.input,
    callId: call.id,
    turnId: ctx.input.turnId,
    cwd: ctx.input.cwd,
    trace: ctx.deps.trace,
    signal: ctx.deps.signal,
    ...(decision.policy === undefined
      ? {}
      : { policy: { decision: decision.policy.action, reasons: [decision.policy.reason] } }),
    ...(decision.approvedItems === undefined ? {} : { approvedItems: decision.approvedItems }),
  })
  const { result } = run
  const durationMs = Math.max(0, ctx.deps.clock.now() - started)
  ctx.trace('tool.result', {
    callId: call.id,
    name: call.name,
    status: run.status,
    ok: result.ok,
    ...(result.ok ? {} : { error: truncated(result.error.message) }),
  })
  const base = {
    type: 'tool.result' as const,
    callId: call.id,
    status: run.status,
    summary: result.ok ? summarizeContent(result.content) : result.error.message,
    ...pathsOf(result),
    ...linksOf(result),
    ...sourceOf(result),
    untrusted: result.untrusted,
    durationMs,
  }
  const event = result.ok ? base : { ...base, error: result.error }
  const shown = modelFacingContent(result.content, result.untrusted, `tool:${call.name}`)
  const content = warn ? `${shown}\n${REPEAT_WARNING}` : shown
  return {
    events: [event],
    content,
    ...(run.status === 'cancelled' ? { cancelled: true as const } : {}),
  }
}

async function reportFor(
  ctx: TurnContext,
  call: ResolvedCall,
  decision: CallDecision,
  warn: boolean,
): Promise<CallReport> {
  if (ctx.deps.signal.aborted) throw new SirusError('cancelled', 'Cancelled')
  if (!decision.allowed) return deniedReport(call, decision, 0)
  return runAllowed(ctx, call, decision, warn)
}

/** A `tool.result` for each announced call that never got one. */
function* cancelUnanswered(
  ctx: TurnContext,
  calls: readonly ResolvedCall[],
  answered: ReadonlySet<string>,
): Generator<TurnEventPayload> {
  for (const call of calls) {
    if (answered.has(call.id)) continue
    ctx.trace('tool.result', { callId: call.id, name: call.name, status: 'cancelled', ok: false })
    yield {
      type: 'tool.result',
      callId: call.id,
      status: 'cancelled',
      summary: 'Not run: the turn ended first.',
      untrusted: false,
      durationMs: 0,
      error: { code: 'cancelled', message: `${call.name} was not run: the turn ended first` },
    }
  }
}

/**
 * Announce, authorise and run the validated calls of one reply, one after
 * another. Every call gets exactly one `tool.result`, even when it is denied.
 */
export async function* executeCalls(
  ctx: TurnContext,
  state: LoopState,
  stepId: string,
  calls: readonly ResolvedCall[],
  warned: ReadonlySet<string>,
): AsyncGenerator<TurnEventPayload, ExecutedCalls> {
  yield { type: 'progress.note', text: progressNote(calls.map((call) => call.name)), stepId }
  for (const call of calls) {
    const args = redactArguments(call.arguments)
    ctx.trace('tool.call', { callId: call.id, name: call.name, args })
    yield {
      type: 'tool.call',
      callId: call.id,
      name: call.name,
      label: labelFor(call.name, call.arguments),
      args,
      stepId,
    }
  }
  const answered = new Set<string>()
  let decided: DecisionSet
  let messages: readonly ChatMessage[] = []
  try {
    decided = yield* decideCalls(ctx, state, calls)
    for (const call of calls) {
      const decision = decided.decisions.get(call.id) ?? {
        allowed: false,
        reason: 'No decision was made.',
      }
      const report = await reportFor(ctx, call, decision, warned.has(call.id))
      yield* report.events
      answered.add(call.id)
      if (report.cancelled) throw new SirusError('cancelled', 'Cancelled')
      const message = ctx.strategy.toolMessage(toolCall(call), report.content)
      messages = [...messages, message]
    }
  } catch (error) {
    // Every announced call gets its one result, even when the turn is cut short.
    yield* cancelUnanswered(ctx, calls, answered)
    throw error
  }
  const { decisions, asksUsed } = decided
  const ran = calls.filter((call) => decisions.get(call.id)?.allowed === true).map((c) => c.name)
  const next = withStats(withMessages(state, []), { toolCalls: calls.length })
  return { state: { ...next, asksUsed, ran: [...state.ran, ...ran] }, messages }
}
