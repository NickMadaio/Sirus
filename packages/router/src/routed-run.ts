import {
  askQuestion,
  createEventSequencer,
  isTerminalTurnState,
  isSirusError,
  type EventStamper,
  type RouteRecord,
  type Question,
  type RunTurn,
  type TurnDeps,
  type TurnEvent,
  type TurnEventPayload,
  type TurnInput,
  type TurnStats,
} from '@sirus/contracts'
import { CANCEL_CHOICE_ID, LOAD_CHOICE_ID } from './cold-model.js'
import {
  escalationNote,
  shouldEscalate,
  statsFromEvents,
  type EscalationVerdict,
} from './escalation.js'
import type { SubtaskBus } from './delegate.js'

/** One run of the loop: its input and its dependencies. */
export interface Attempt {
  readonly input: TurnInput
  readonly deps: TurnDeps
}

/** A question that, answered yes, switches the turn to another attempt. */
export interface Offer {
  readonly question: Question
  /**
   * The attempt to run on a yes; `undefined` if it cannot be set up now. A throw is reported to
   * the user as a note with its message. `signal` is the turn's: cancelling the turn aborts it.
   */
  accept(signal?: AbortSignal): Promise<Attempt | undefined>
  /**
   * Nothing else can run: the turn's first attempt is only a stand-in. Anything but a yes that
   * works ends the turn instead of running it.
   */
  readonly required?: boolean
}

export interface RoutedPlan {
  /** What runs if nothing is asked, or the answer is no: the model that is already loaded. */
  readonly first: Attempt
  /** Progress notes shown before the run starts (why a model was not used). */
  readonly notes?: readonly string[]
  /** The line saying how the turn was routed by the decision model, shown before the notes. */
  readonly routeNote?: string
  /** The same routing, as data, for the chip at the top of the turn. */
  readonly route?: RouteRecord
  /** Asked before the first run, when the chosen model is not loaded. */
  readonly cold?: Offer
  /**
   * Asked after a run that struggled: given why, the attempt that struggled and what it did, the
   * offer of a larger model (if there is one). Absent means no suggestion beyond a note.
   */
  readonly escalate?: (
    verdict: EscalationVerdict,
    struggled: Attempt,
    context: EscalationContext,
  ) => Promise<Offer | undefined>
  readonly stepCap: number
  /** Where `delegate` puts its subtask events. */
  readonly bus: SubtaskBus
}

/** What the struggling attempt did, for the retry offer's warning. */
export interface EscalationContext {
  /** Calls that change things (files, shell) made by the attempt; a retry may repeat them. */
  readonly sideEffectCalls: number
}

interface Ctx {
  readonly plan: RoutedPlan
  readonly run: RunTurn
  readonly stamp: EventStamper
}

interface Relayed {
  readonly seen: readonly TurnEvent[]
  /** The `final` and terminal `turn.state` kept back until escalation is decided. */
  readonly held: readonly TurnEvent[]
}

const ENVELOPE = new Set(['turnId', 'seq', 'ts', 'parentId'])

function payloadOf(event: TurnEvent): TurnEventPayload {
  const entries = Object.entries(event).filter(([key]) => !ENVELOPE.has(key))
  return Object.fromEntries(entries) as TurnEventPayload
}

const isEnding = (event: TurnEvent): boolean =>
  event.type === 'final' || (event.type === 'turn.state' && isTerminalTurnState(event.state))

const note = (ctx: Ctx, text: string): TurnEvent => ctx.stamp({ type: 'progress.note', text })

/** A note that also says which model runs from here on, so every surface shows the real one. */
const modelNote = (ctx: Ctx, text: string, attempt: Attempt): TurnEvent =>
  ctx.stamp({ type: 'progress.note', text, model: attempt.input.model })

/** Sum two runs' stats: a retried turn reports the work of both. */
function addStats(a: TurnStats, b: TurnStats): TurnStats {
  return {
    steps: a.steps + b.steps,
    toolCalls: a.toolCalls + b.toolCalls,
    repairs: a.repairs + b.repairs,
    promptTokens: a.promptTokens + b.promptTokens,
    evalTokens: a.evalTokens + b.evalTokens,
    durationMs: a.durationMs + b.durationMs,
  }
}

interface RelayOptions {
  /** Drop the loop's own `turn.started` and first `working` state (already sent). */
  readonly skipStart: boolean
  /** Keep the `final` and terminal state back for the caller to decide. */
  readonly hold: boolean
  /** Stats of an earlier run to add into this run's `final`. */
  readonly carry?: TurnStats
}

function finalWithCarry(event: TurnEvent, carry: TurnStats | undefined): TurnEventPayload {
  const payload = payloadOf(event)
  if (carry === undefined || payload.type !== 'final') return payload
  return { ...payload, result: { ...payload.result, stats: addStats(carry, payload.result.stats) } }
}

/** Pass the loop's events on, restamped, with `delegate`'s subtask events in their place. */
async function* relay(
  ctx: Ctx,
  attempt: Attempt,
  options: RelayOptions,
): AsyncGenerator<TurnEvent, Relayed> {
  let seen: readonly TurnEvent[] = []
  let held: readonly TurnEvent[] = []
  let skipped = { started: !options.skipStart, working: !options.skipStart }
  for await (const event of ctx.run(attempt.input, attempt.deps)) {
    seen = [...seen, event]
    for (const queued of ctx.plan.bus.drain()) yield ctx.stamp(queued)
    if (!skipped.started && event.type === 'turn.started') {
      skipped = { ...skipped, started: true }
      continue
    }
    if (!skipped.working && event.type === 'turn.state' && event.state === 'working') {
      skipped = { ...skipped, working: true }
      continue
    }
    if (options.hold && isEnding(event)) held = [...held, event]
    else yield ctx.stamp(finalWithCarry(event, options.carry))
  }
  for (const queued of ctx.plan.bus.drain()) yield ctx.stamp(queued)
  return { seen, held }
}

type OfferResult =
  | { readonly cancelled: true }
  | { readonly cancelled: false; readonly attempt: Attempt | undefined }

/** Put an offer to the user as an ordinary question and wait. A no, or no answer, declines it. */
async function* putOffer(
  ctx: Ctx,
  attempt: Attempt,
  offer: Offer,
): AsyncGenerator<TurnEvent, OfferResult> {
  const { ask, signal } = attempt.deps
  yield ctx.stamp({ type: 'question', question: offer.question })
  yield ctx.stamp({ type: 'turn.state', state: 'waiting_input' })
  let accepted = false
  try {
    const answer = await askQuestion(ask, offer.question, signal)
    yield ctx.stamp({ type: 'question.answered', answer })
    if (answer.source === 'user' && answer.choiceId === CANCEL_CHOICE_ID) {
      return { cancelled: true }
    }
    accepted = answer.source === 'user' && answer.choiceId === LOAD_CHOICE_ID
  } catch (error) {
    if (signal.aborted || (isSirusError(error) && error.code === 'cancelled')) {
      return { cancelled: true }
    }
  }
  yield ctx.stamp({ type: 'turn.state', state: 'working' })
  if (!accepted) return { cancelled: false, attempt: undefined }
  try {
    return { cancelled: false, attempt: await offer.accept(signal) }
  } catch (error) {
    if (signal.aborted) return { cancelled: true }
    yield note(ctx, error instanceof Error ? error.message : String(error))
  }
  return { cancelled: false, attempt: undefined }
}

function* cancelledEnd(ctx: Ctx): Generator<TurnEvent, void> {
  const stats = {
    steps: 0,
    toolCalls: 0,
    repairs: 0,
    promptTokens: 0,
    evalTokens: 0,
    durationMs: 0,
  }
  const result = {
    summary: 'Cancelled.',
    artifactIds: [],
    sources: [],
    assumptions: [],
    couldNotDo: [],
    ending: 'cancelled',
    stats,
  } as const
  yield ctx.stamp({ type: 'final', result })
  yield ctx.stamp({ type: 'turn.state', state: 'cancelled' })
}

function* opening(ctx: Ctx): Generator<TurnEvent> {
  const { input } = ctx.plan.first
  yield ctx.stamp({
    type: 'turn.started',
    mode: input.mode,
    model: input.model,
    text: input.text,
    ...(input.projectId === undefined ? {} : { projectId: input.projectId }),
    ...(input.userSkill === undefined ? {} : { userSkill: input.userSkill }),
  })
  yield ctx.stamp({ type: 'turn.state', state: 'working' })
  if (ctx.plan.routeNote !== undefined) {
    yield ctx.stamp({
      type: 'progress.note',
      text: ctx.plan.routeNote,
      routing: true,
      ...(ctx.plan.route === undefined ? {} : { route: ctx.plan.route }),
    })
  }
  for (const text of ctx.plan.notes ?? []) yield note(ctx, text)
}

/** How many of an attempt's calls changed things, by the side effects its tools declare. */
function countSideEffectCalls(attempt: Attempt, events: readonly TurnEvent[]): number {
  return events.filter(
    (event) =>
      event.type === 'tool.call' &&
      (attempt.deps.tools.get(event.name)?.sideEffects ?? 'none') !== 'none',
  ).length
}

type RetryChoice = Attempt | 'cancelled' | undefined

/** After a run that struggled: say so, and offer a retry with a larger model if there is one. */
async function* suggestRetry(
  ctx: Ctx,
  attempt: Attempt,
  relayed: Relayed,
): AsyncGenerator<TurnEvent, RetryChoice> {
  const stats = statsFromEvents(relayed.seen, ctx.plan.stepCap)
  if (stats === undefined || attempt.deps.signal.aborted) return undefined
  const verdict = shouldEscalate(stats)
  if (!verdict.escalate) return undefined
  yield note(ctx, escalationNote(attempt.input.model.name, verdict.reasons))
  const context = { sideEffectCalls: countSideEffectCalls(attempt, relayed.seen) }
  const offer = await ctx.plan.escalate?.(verdict, attempt, context)
  if (offer === undefined) return undefined
  const result = yield* putOffer(ctx, attempt, offer)
  return result.cancelled ? 'cancelled' : result.attempt
}

function finalStats(events: readonly TurnEvent[]): TurnStats | undefined {
  const final = events.find((event) => event.type === 'final')
  return final?.type === 'final' ? final.result.stats : undefined
}

/**
 * Run a routed turn as one event stream. If the chosen model is cold, ask first and run the
 * loaded one on a no. Run the loop; if it struggled, say so and offer one retry with a larger
 * model (never automatic). Every event is restamped so seq stays gapless across the pieces.
 */
export async function* runRouted(plan: RoutedPlan, run: RunTurn): AsyncGenerator<TurnEvent> {
  const { first } = plan
  const stamp = createEventSequencer({
    turnId: first.input.turnId,
    clock: first.deps.clock,
    ...(first.input.parentId === undefined ? {} : { parentId: first.input.parentId }),
  })
  const ctx: Ctx = { plan, run, stamp }
  const opened =
    plan.cold !== undefined || plan.routeNote !== undefined || (plan.notes?.length ?? 0) > 0
  let attempt = first
  if (opened) yield* opening(ctx)
  if (plan.cold !== undefined) {
    const result = yield* putOffer(ctx, first, plan.cold)
    if (result.cancelled || (plan.cold.required === true && result.attempt === undefined)) {
      yield* cancelledEnd(ctx)
      return
    }
    if (result.attempt !== undefined) {
      attempt = result.attempt
      yield modelNote(ctx, `Using ${attempt.input.model.name}.`, attempt)
    }
  }
  const relayed = yield* relay(ctx, attempt, {
    skipStart: opened,
    hold: plan.escalate !== undefined,
  })
  const retry = yield* suggestRetry(ctx, attempt, relayed)
  if (retry !== undefined && retry !== 'cancelled') {
    yield modelNote(ctx, `Retrying with ${retry.input.model.name}.`, retry)
    const carry = finalStats(relayed.held)
    yield* relay(ctx, retry, {
      skipStart: true,
      hold: false,
      ...(carry === undefined ? {} : { carry }),
    })
    return
  }
  // Declined, or cancelled while asking: the first run's answer stands.
  for (const event of relayed.held) yield ctx.stamp(payloadOf(event))
}
