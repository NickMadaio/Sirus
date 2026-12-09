import {
  askQuestion,
  createEventSequencer,
  isTerminalTurnState,
  isSirusError,
  type EventStamper,
  type Question,
  type RunTurn,
  type TurnDeps,
  type TurnEvent,
  type TurnEventPayload,
  type TurnInput,
} from '@sirus/contracts'
import { LOAD_CHOICE_ID } from './cold-model.js'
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
  /** The attempt to run on a yes; `undefined` if it cannot be set up now. */
  accept(): Promise<Attempt | undefined>
}

export interface RoutedPlan {
  /** What runs if nothing is asked, or the answer is no: the model that is already loaded. */
  readonly first: Attempt
  /** Progress notes shown before the run starts (why a model was not used). */
  readonly notes?: readonly string[]
  /** Asked before the first run, when the chosen model is not loaded. */
  readonly cold?: Offer
  /** Asked after a run that struggled; absent means no suggestion beyond a note. */
  /** Given why, and the attempt that struggled, the offer of a larger model (if there is one). */
  readonly escalate?: (verdict: EscalationVerdict, struggled: Attempt) => Promise<Offer | undefined>
  readonly stepCap: number
  /** Where `delegate` puts its subtask events. */
  readonly bus: SubtaskBus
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

/** Pass the loop's events on, restamped, with `delegate`'s subtask events in their place. */
async function* relay(
  ctx: Ctx,
  attempt: Attempt,
  options: { readonly skipStart: boolean; readonly hold: boolean },
): AsyncGenerator<TurnEvent, Relayed> {
  let seen: readonly TurnEvent[] = []
  let held: readonly TurnEvent[] = []
  for await (const event of ctx.run(attempt.input, attempt.deps)) {
    const index = seen.length
    seen = [...seen, event]
    for (const queued of ctx.plan.bus.drain()) yield ctx.stamp(queued)
    if (options.skipStart && index < 2) continue
    if (options.hold && isEnding(event)) held = [...held, event]
    else yield ctx.stamp(payloadOf(event))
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
    accepted = answer.source === 'user' && answer.choiceId === LOAD_CHOICE_ID
  } catch (error) {
    if (signal.aborted || (isSirusError(error) && error.code === 'cancelled')) {
      return { cancelled: true }
    }
  }
  yield ctx.stamp({ type: 'turn.state', state: 'working' })
  return { cancelled: false, attempt: accepted ? await offer.accept() : undefined }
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
  })
  yield ctx.stamp({ type: 'turn.state', state: 'working' })
  for (const text of ctx.plan.notes ?? []) yield note(ctx, text)
}

/** After a run that struggled: say so, and offer a retry with a larger model if there is one. */
async function* suggestRetry(ctx: Ctx, attempt: Attempt, relayed: Relayed) {
  const stats = statsFromEvents(relayed.seen, ctx.plan.stepCap)
  if (stats === undefined || attempt.deps.signal.aborted) return undefined
  const verdict = shouldEscalate(stats)
  if (!verdict.escalate) return undefined
  yield note(ctx, escalationNote(attempt.input.model.name, verdict.reasons))
  const offer = await ctx.plan.escalate?.(verdict, attempt)
  if (offer === undefined) return undefined
  const result = yield* putOffer(ctx, attempt, offer)
  if (result.cancelled) return 'cancelled' as const
  return result.attempt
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
  const opened = plan.cold !== undefined || (plan.notes?.length ?? 0) > 0
  let attempt = first
  if (opened) yield* opening(ctx)
  if (plan.cold !== undefined) {
    const result = yield* putOffer(ctx, first, plan.cold)
    if (result.cancelled) {
      yield* cancelledEnd(ctx)
      return
    }
    attempt = result.attempt ?? attempt
  }
  const relayed = yield* relay(ctx, attempt, {
    skipStart: opened,
    hold: plan.escalate !== undefined,
  })
  const retry = yield* suggestRetry(ctx, attempt, relayed)
  if (retry === 'cancelled') {
    yield* cancelledEnd(ctx)
    return
  }
  if (retry !== undefined) {
    yield note(ctx, `Retrying with ${retry.input.model.name}.`)
    yield* relay(ctx, retry, { skipStart: true, hold: false })
    return
  }
  for (const event of relayed.held) yield ctx.stamp(payloadOf(event))
}
