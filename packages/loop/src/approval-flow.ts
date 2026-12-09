import {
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

function approvalRequest(ctx: TurnContext, calls: readonly ResolvedCall[]): ApprovalRequest {
  const items = calls.map((call) => ({
    id: call.id,
    label: call.name,
    detail: JSON.stringify(redactArguments(call.arguments)).slice(0, MAX_DETAIL),
    risk: RISK[call.tool.sideEffects],
  }))
  const names = calls.map((call) => call.name).join(', ')
  return {
    id: ctx.deps.idGen.next('approval'),
    title: calls.length === 1 ? `Allow ${names}?` : `Allow ${String(calls.length)} actions?`,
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

/** Ask the user about every call that needs it, on one card; items can be approved one by one. */
async function* askUser(
  ctx: TurnContext,
  calls: readonly ResolvedCall[],
): AsyncGenerator<TurnEventPayload, ReadonlyMap<string, CallDecision>> {
  const request = approvalRequest(ctx, calls)
  yield { type: 'approval.request', request }
  yield { type: 'turn.state', state: 'waiting_approval' }
  let decisions: ReadonlyMap<string, CallDecision>
  try {
    const outcome = await askApproval(ctx.deps.ask, request, ctx.deps.signal)
    yield { type: 'approval.verdict', verdict: outcome.verdict }
    const note = outcome.verdict.note
    const refusal = `The user denied this call.${note ? ` They said: "${note}"` : ''}`
    const approved = new Set(outcome.approvedItemIds)
    decisions = pairWith(calls, (call) => (approved.has(call.id) ? allow : deny(refusal)))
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
  const raw = await Promise.all(calls.map((call) => decide(ctx, call)))
  const byId = new Map(calls.map((call, index) => [call.id, raw[index]] as const))
  for (const call of calls)
    ctx.trace('policy', { callId: call.id, name: call.name, ...byId.get(call.id) })
  const asking = calls.filter((call) => byId.get(call.id)?.action === 'ask')
  const budgetLeft = ctx.options.askBudget - state.asksUsed > 0
  const asked =
    asking.length === 0 || !budgetLeft
      ? pairWith(asking, () =>
          deny('The approval budget for this turn is spent, so this call was not run.'),
        )
      : yield* askUser(ctx, asking)
  const decisions = new Map(
    calls.map((call) => {
      const verdict = byId.get(call.id)
      const decision =
        verdict?.action === 'run'
          ? allow
          : (asked.get(call.id) ?? deny(`Blocked: ${verdict?.reason ?? 'not allowed'}.`))
      return [call.id, decision] as const
    }),
  )
  return { decisions, asksUsed: state.asksUsed + (asking.length > 0 && budgetLeft ? 1 : 0) }
}
