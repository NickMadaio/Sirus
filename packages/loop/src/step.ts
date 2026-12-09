import {
  LOOP_LIMITS,
  SirusError,
  toSirusError,
  type ChatMessage,
  type ToolCall,
  type TurnEventPayload,
} from '@sirus/contracts'
import { executeCalls } from './execute-calls.js'
import { callKey, recordCall, type CallCounts } from './guards.js'
import { isTruncated, requestWithRetry, type Attempt, type Requested } from './attempt.js'
import { withMessages, withStats, type LoopState, type TurnContext } from './context.js'
import { answered, contextFilled, loopDetected, type Outcome } from './outcome.js'
import type { RawCall } from './raw-call.js'
import { resolveCall, type CallResolution, type ResolvedCall } from './resolve-call.js'

export interface StepResult {
  readonly state: LoopState
  readonly outcome?: Outcome
}

type StepGen = AsyncGenerator<TurnEventPayload, StepResult>

/** Give every call an id the turn has not used yet, keeping the provider's when it is fresh. */
function withIds(ctx: TurnContext, state: LoopState, calls: readonly RawCall[]) {
  const used = new Set(state.usedCallIds)
  const identified = calls.map((call) => {
    const fresh = call.id !== undefined && !used.has(call.id)
    const id = fresh ? call.id : ctx.deps.idGen.next('call')
    used.add(id)
    return { id, call }
  })
  return { identified, used }
}

interface Resolved {
  readonly resolutions: readonly CallResolution[]
  readonly history: readonly ToolCall[]
}

function resolveAll(
  ctx: TurnContext,
  identified: ReturnType<typeof withIds>['identified'],
): Resolved {
  const resolutions = identified.map(({ id, call }) => resolveCall(call, id, ctx.deps.tools))
  const history = identified.map(({ id, call }, index) => {
    const resolution = resolutions[index]
    const name = resolution?.ok === true ? resolution.call.name : call.name
    return { id, name, arguments: call.arguments }
  })
  return { resolutions, history }
}

/** What to tell the model after a reply that could not be used, then the next attempt's state. */
function feedback(
  ctx: TurnContext,
  attempt: Attempt,
  notes: readonly string[],
  history: readonly ToolCall[],
): LoopState {
  const assistant = ctx.strategy.assistantMessage(attempt.reply, history)
  const replies: readonly ChatMessage[] =
    history.length === 0
      ? [{ role: 'user', content: `${notes.join(' ')} Reply again in the required format.` }]
      : history.map((call, index) => ctx.strategy.toolMessage(call, notes[index] ?? 'Not run.'))
  return withMessages(attempt.state, [assistant, ...replies])
}

function guardCalls(counts: CallCounts, calls: readonly ResolvedCall[]) {
  return calls.reduce(
    (acc, call) => {
      const result = recordCall(acc.counts, callKey(call.name, call.arguments))
      return {
        counts: result.counts,
        stopped: acc.stopped ?? (result.level === 'stop' ? call.name : undefined),
        warned: result.level === 'warn' ? new Set([...acc.warned, call.id]) : acc.warned,
      }
    },
    { counts, stopped: undefined as string | undefined, warned: new Set<string>() },
  )
}

/** Run the validated calls of a reply, unless the identical-call guard stops the turn. */
async function* runCalls(
  ctx: TurnContext,
  attempt: Attempt,
  stepId: string,
  resolved: readonly ResolvedCall[],
  used: ReadonlySet<string>,
): StepGen {
  const guard = guardCalls(attempt.state.callCounts, resolved)
  const repairs = resolved.flatMap((call) => call.repairs).length + attempt.parsed.repairs.length
  const state = withStats(
    { ...attempt.state, callCounts: guard.counts, usedCallIds: used },
    { repairs },
  )
  if (guard.stopped !== undefined) {
    ctx.trace('guard', { kind: 'identical-call', name: guard.stopped, action: 'stop' })
    yield { type: 'step.finished', stepId, status: 'failed', summary: 'Repeated the same call' }
    return { state, outcome: loopDetected(state, guard.stopped) }
  }
  for (const id of guard.warned)
    ctx.trace('guard', { kind: 'identical-call', callId: id, action: 'warn' })
  const calls = resolved.map(toolCallOf)
  const run = yield* executeCalls(ctx, state, stepId, resolved, guard.warned)
  const assistant = ctx.strategy.assistantMessage(attempt.reply, calls)
  const next = withMessages(run.state, [assistant, ...run.messages])
  yield {
    type: 'step.finished',
    stepId,
    status: 'done',
    summary: `Ran ${resolved.map((c) => c.name).join(', ')}`,
  }
  return { state: next }
}

const toolCallOf = (call: ResolvedCall): ToolCall => ({
  id: call.id,
  name: call.name,
  arguments: call.arguments,
})

function failedStep(
  stepId: string,
  state: LoopState,
  problem: string,
): readonly [TurnEventPayload, StepResult] {
  const message = `The model did not produce a valid tool call after ${String(LOOP_LIMITS.validationRetries)} retries: ${problem}`
  const error = new SirusError('invalid_tool_call', message)
  const summary = `I could not finish: ${message}`
  const event = { type: 'step.finished', stepId, status: 'failed', summary: problem } as const
  return [event, { state, outcome: { ending: 'failed', summary, error } }]
}

/** The reply was cut off at the window: end the turn honestly, using nothing from it. */
function* truncatedStep(
  ctx: TurnContext,
  attempt: Attempt,
  stepId: string,
): Generator<TurnEventPayload, StepResult> {
  const stats = attempt.reply.stats
  ctx.trace('guard', {
    kind: 'truncated',
    doneReason: stats?.doneReason ?? 'stop',
    promptTokens: stats?.promptTokens ?? 0,
    evalTokens: stats?.evalTokens ?? 0,
    numCtx: ctx.options.numCtx,
  })
  yield { type: 'step.finished', stepId, status: 'failed', summary: 'The context window filled up' }
  const outcome = contextFilled(attempt.state, attempt.reply.content, ctx.options.numCtx)
  return { state: attempt.state, outcome }
}

/** The notes sent back for a reply with a problem, one per call. */
function problemNotes(resolutions: readonly CallResolution[]): readonly string[] {
  return resolutions.map((resolution) =>
    resolution.ok
      ? 'Not run, because another call in your reply was invalid. Send it again.'
      : resolution.message,
  )
}

/**
 * One step: ask the model, repair and validate what it sent back, and run the
 * calls. A reply that cannot be used is sent back with a short error for up
 * to `validationRetries` retries; after that the step fails.
 */
export async function* runStep(ctx: TurnContext, state: LoopState, stepNo: number): StepGen {
  const stepId = ctx.deps.idGen.next('step')
  yield { type: 'step.started', stepId, title: `Step ${String(stepNo)}` }
  const body = stepBody(ctx, state, stepId)
  let finished = false
  try {
    for (;;) {
      const next = await body.next()
      if (next.done === true) return next.value
      if (next.value.type === 'step.finished') finished = true
      yield next.value
    }
  } catch (error) {
    // A step that was opened is always closed, even when it throws (cancel, provider failure).
    if (!finished) {
      const cancelled = toSirusError(error).code === 'cancelled'
      yield {
        type: 'step.finished',
        stepId,
        status: 'failed',
        summary: cancelled ? 'Cancelled' : toSirusError(error).message,
      }
    }
    throw error
  }
}

async function* stepBody(ctx: TurnContext, state: LoopState, stepId: string): StepGen {
  let current = withStats(state, { steps: 1 })
  let providerRetried = false
  for (let retries = 0; ; retries += 1) {
    const requested: Requested = yield* requestWithRetry(ctx, current, !providerRetried)
    providerRetried = providerRetried || requested.retried
    const { attempt } = requested
    const { parsed } = attempt
    if (isTruncated(attempt.reply.stats, ctx.options.numCtx)) {
      return yield* truncatedStep(ctx, attempt, stepId)
    }
    if (parsed.kind === 'final') {
      yield { type: 'step.finished', stepId, status: 'done', summary: 'Answered' }
      return { state: attempt.state, outcome: answered(parsed.answer) }
    }
    const rawCalls = parsed.kind === 'calls' ? parsed.calls : []
    const { identified, used } = withIds(ctx, attempt.state, rawCalls)
    const { resolutions, history } = resolveAll(ctx, identified)
    const problems = parsed.kind === 'invalid' ? [parsed.reason] : problemNotes(resolutions)
    const bad = parsed.kind === 'invalid' || resolutions.some((resolution) => !resolution.ok)
    if (!bad) {
      const ok = resolutions.flatMap((resolution) => (resolution.ok ? [resolution.call] : []))
      return yield* runCalls(ctx, attempt, stepId, ok, used)
    }
    ctx.trace('validation', { retries, problems })
    const next = { ...feedback(ctx, attempt, problems, history), usedCallIds: used }
    if (retries >= LOOP_LIMITS.validationRetries) {
      const [event, result] = failedStep(stepId, next, problems.join(' '))
      yield event
      return result
    }
    current = withStats(next, { repairs: parsed.repairs.length })
  }
}
