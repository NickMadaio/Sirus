import {
  MAX_DIFF_CHARS,
  askApproval,
  isSirusError,
  tierDecision,
  type ApprovalItem,
  type ApprovalRequest,
  type PolicyDecision,
  type SideEffects,
  type TurnEventPayload,
} from '@sirus/contracts'
import type { LoopState, TurnContext } from './context.js'
import { redactArguments } from './redact.js'
import type { ResolvedCall } from './resolve-call.js'

/** Whether one call may run, and if not, what the model is told. */
export interface CallDecision {
  readonly allowed: boolean
  readonly reason: string
  /** The gate's decision, passed on to the tool as `ctx.policy`. */
  readonly policy?: PolicyDecision
  /** For a call whose card listed several items: the entries the user approved. */
  readonly approvedItems?: readonly string[]
}

export interface DecisionSet {
  readonly decisions: ReadonlyMap<string, CallDecision>
  readonly asksUsed: number
}

const RISK: Readonly<Record<SideEffects, ApprovalItem['risk']>> = {
  none: 'low',
  local: 'medium',
  external: 'high',
}

const MAX_DETAIL = 200

/** The gate's decision. A `deny`-tier tool is blocked even if a gate says run; a gate that throws blocks. */
async function decide(ctx: TurnContext, call: ResolvedCall): Promise<PolicyDecision> {
  if (call.tool.tier === 'deny') return tierDecision('deny')
  const gate = ctx.deps.policy
  if (gate === undefined) return tierDecision(call.tool.tier)
  try {
    return await gate.decide(
      { id: call.id, name: call.name, arguments: call.arguments },
      call.tool,
      ctx.input,
    )
  } catch (error) {
    if (ctx.deps.signal.aborted) throw error
    return { action: 'block', reason: 'the policy check failed, so the call was not allowed' }
  }
}

/** One card item per `approvalItems` entry of a call, or the whole call as one item. */
interface CardEntry {
  readonly itemId: string
  readonly call: ResolvedCall
  /** Set when the card item stands for one entry of the call, not the whole call. */
  readonly entry?: string
}

/** The entries a call can be approved by, when it has at least two. */
function entriesOf(call: ResolvedCall): readonly string[] | undefined {
  const entries = call.tool.approvalItems?.(call.input)
  return entries !== undefined && entries.length >= 2 ? entries : undefined
}

/** The id of the card item for entry `index` of a call: index-based, so any text is safe. */
export const itemIdFor = (callId: string, index: number): string => `${callId}#${String(index)}`

function cardEntries(calls: readonly ResolvedCall[]): readonly CardEntry[] {
  return calls.flatMap((call): readonly CardEntry[] => {
    const entries = entriesOf(call)
    if (entries === undefined) return [{ itemId: call.id, call }]
    return entries.map((entry, index) => ({ itemId: itemIdFor(call.id, index), call, entry }))
  })
}

function itemDetail(call: ResolvedCall, lines: readonly string[] | undefined): string {
  const text =
    lines !== undefined && lines.length > 0
      ? lines.join(' ')
      : JSON.stringify(redactArguments(call.arguments))
  return text.slice(0, MAX_DETAIL)
}

/** The tool's own diff of what the call would change, cut to fit; absent if it has none or fails. */
async function previewOf(call: ResolvedCall): Promise<string | undefined> {
  if (call.tool.preview === undefined) return undefined
  try {
    const diff = await call.tool.preview(call.input)
    if (diff === undefined || diff === '') return undefined
    return diff.length > MAX_DIFF_CHARS ? `${diff.slice(0, MAX_DIFF_CHARS - 1)}…` : diff
  } catch {
    return undefined
  }
}

async function approvalRequest(
  ctx: TurnContext,
  entries: readonly CardEntry[],
  raw: ReadonlyMap<string, PolicyDecision>,
): Promise<ApprovalRequest> {
  const calls = [...new Map(entries.map((e) => [e.call.id, e.call] as const)).values()]
  const items = await Promise.all(
    entries.map(async ({ itemId, call, entry }) => {
      const diff = entry === undefined ? await previewOf(call) : undefined
      return {
        id: itemId,
        label: entry ?? call.name,
        detail: itemDetail(call, raw.get(call.id)?.lines),
        ...(diff === undefined ? {} : { diff }),
        risk: RISK[call.tool.sideEffects],
      }
    }),
  )
  const names = calls.map((call) => call.name).join(', ')
  const title =
    calls.length === 1
      ? entries.length > 1
        ? `Allow ${names} on ${String(entries.length)} items?`
        : `Allow ${names}?`
      : `Allow ${String(calls.length)} actions?`
  return {
    id: ctx.deps.idGen.next('approval'),
    title,
    summary: `SIRUS wants to run: ${names}.`,
    items,
    ...(calls.length === 1 ? { callId: calls[0]?.id ?? '' } : {}),
  }
}

const deny = (reason: string): CallDecision => ({ allowed: false, reason })
const allow: CallDecision = { allowed: true, reason: 'allowed' }

function pairWith<T>(calls: readonly ResolvedCall[], value: (call: ResolvedCall) => T) {
  return new Map(calls.map((call) => [call.id, value(call)] as const))
}

/** What the verdict means for one call: allowed whole, allowed for some entries, or denied. */
function decisionFor(
  call: ResolvedCall,
  entries: readonly CardEntry[],
  approved: ReadonlySet<string>,
  refusal: string,
): CallDecision {
  const mine = entries.filter((entry) => entry.call.id === call.id)
  const yes = mine.filter((entry) => approved.has(entry.itemId))
  if (yes.length === 0) return deny(refusal)
  if (mine.every((entry) => entry.entry === undefined)) return allow
  const items = yes.flatMap((entry) => (entry.entry === undefined ? [] : [entry.entry]))
  return { allowed: true, reason: 'allowed', approvedItems: items }
}

/** Ask the user about every call that needs it, on one card; items can be approved one by one. */
async function* askUser(
  ctx: TurnContext,
  calls: readonly ResolvedCall[],
  raw: ReadonlyMap<string, PolicyDecision>,
): AsyncGenerator<TurnEventPayload, ReadonlyMap<string, CallDecision>> {
  const entries = cardEntries(calls)
  const request = await approvalRequest(ctx, entries, raw)
  yield { type: 'approval.request', request }
  yield { type: 'turn.state', state: 'waiting_approval' }
  let decisions: ReadonlyMap<string, CallDecision>
  try {
    const outcome = await askApproval(ctx.deps.ask, request, ctx.deps.signal)
    yield { type: 'approval.verdict', verdict: outcome.verdict }
    const note = outcome.verdict.note
    const refusal = `The user denied this call.${note ? ` They said: "${note}"` : ''}`
    const approved = new Set(outcome.approvedItemIds)
    decisions = pairWith(calls, (call) => decisionFor(call, entries, approved, refusal))
  } catch (error) {
    if (ctx.deps.signal.aborted || (isSirusError(error) && error.code === 'cancelled')) throw error
    ctx.trace('error', { where: 'ask', message: String(error) })
    decisions = pairWith(calls, () =>
      deny('No valid answer came back, so the call was not allowed.'),
    )
  }
  yield { type: 'turn.state', state: 'working' }
  return decisions
}

/**
 * Decide every call of one reply. A call runs only if the gate (or its tier)
 * says run, or a verdict from `deps.ask` approves its item. Nothing else can
 * approve: tool output never reaches this code.
 */
export async function* decideCalls(
  ctx: TurnContext,
  state: LoopState,
  calls: readonly ResolvedCall[],
): AsyncGenerator<TurnEventPayload, DecisionSet> {
  const pairs = await Promise.all(
    calls.map(async (call) => [call.id, await decide(ctx, call)] as const),
  )
  const byId = new Map(pairs)
  for (const call of calls)
    ctx.trace('policy', { callId: call.id, name: call.name, ...byId.get(call.id) })
  const asking = calls.filter((call) => byId.get(call.id)?.action === 'ask')
  const budgetLeft = ctx.options.askBudget - state.asksUsed > 0
  const asked =
    asking.length === 0 || !budgetLeft
      ? pairWith(asking, () =>
          deny('The approval budget for this turn is spent, so this call was not run.'),
        )
      : yield* askUser(ctx, asking, byId)
  const decisions = new Map(
    calls.map((call) => {
      const verdict = byId.get(call.id)
      const base =
        verdict?.action === 'run'
          ? allow
          : (asked.get(call.id) ?? deny(`Blocked: ${verdict?.reason ?? 'not allowed'}.`))
      const decision = verdict === undefined ? base : { ...base, policy: verdict }
      return [call.id, decision] as const
    }),
  )
  return { decisions, asksUsed: state.asksUsed + (asking.length > 0 && budgetLeft ? 1 : 0) }
}
