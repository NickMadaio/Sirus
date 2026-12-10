import { z } from 'zod'
import { ApprovalRequestSchema, ApprovalVerdictSchema, withoutDiffs } from './approval.js'
import { ArtifactSchema } from './artifact.js'
import { SirusErrorDataSchema } from './errors.js'
import { ModelRefSchema } from './model-info.js'
import { PermissionModeSchema } from './permission.js'
import { PlanSchema } from './plan.js'
import { IdSchema, IsoTimestampSchema, JsonObjectSchema, type Contract } from './primitives.js'
import { AnswerSchema, QuestionSchema } from './question.js'
import { ToolErrorSchema } from './tool-result.js'
import { ToolNameSchema } from './tool-spec.js'
import { TurnResultSchema } from './turn-result.js'
import { TurnStateSchema } from './turn-state.js'

/** The envelope every turn event shares. Payload keys never reuse these names. */
export const TurnEventEnvelopeSchema = z.strictObject({
  turnId: IdSchema,
  /** Position of this event within its turn: 0, 1, 2, ... with no gaps. */
  seq: z.number().int().nonnegative(),
  /** ISO 8601 timestamp in UTC. */
  ts: IsoTimestampSchema,
  /** The turn that spawned this one, when it is a delegated sub-turn. */
  parentId: IdSchema.optional(),
})

export type TurnEventEnvelope = Contract<typeof TurnEventEnvelopeSchema>

// `Type` must be generic so `z.literal` keeps the literal type for the discriminated union.
// eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters
function event<Type extends string, Shape extends z.ZodRawShape>(type: Type, shape: Shape) {
  return TurnEventEnvelopeSchema.extend({ type: z.literal(type), ...shape })
}

/** How a turn was routed: by the decision model, or by the plain rules (and why). */
export const RouteRecordSchema = z.strictObject({
  by: z.enum(['decision', 'rules']),
  /** The decision model's name, when it decided. */
  decider: z.string().min(1).optional(),
  skill: z.string().min(1),
  role: z.string().min(1).optional(),
  /** The model the route chose when it was made; the turn's real model is `turn.started` or a later note. */
  model: z.string().min(1),
  /** 0 to 1; only when the decision model decided. */
  confidence: z.number().min(0).max(1).optional(),
  /** Why the rules decided although the orchestrator was on (plain words). */
  reason: z.string().min(1).optional(),
})

export type RouteRecord = z.infer<typeof RouteRecordSchema>

const TerminalStateSchema = z.enum(['done', 'failed', 'cancelled'])

/** Every event the core sends. Surfaces only draw these; they hold no logic of their own. */
export const TurnEventSchema = z.discriminatedUnion('type', [
  /** The turn opened. Always seq 0. */
  event('turn.started', {
    mode: z.enum(['chat', 'work']),
    model: ModelRefSchema,
    /** The user's message that started the turn. */
    text: z.string(),
    projectId: IdSchema.optional(),
    /** The user skill this turn followed (the chip or a leading `/name`), if any. */
    userSkill: z.string().min(1).max(64).optional(),
    /** How much this turn asks first (the chat's permission mode). */
    permissionMode: PermissionModeSchema.optional(),
  }),
  /** A checklist, always the whole list. */
  event('plan.proposed', { plan: PlanSchema }),
  event('plan.updated', { plan: PlanSchema }),
  event('step.started', { stepId: IdSchema, title: z.string().min(1) }),
  event('step.finished', {
    stepId: IdSchema,
    status: z.enum(['done', 'failed', 'skipped']),
    summary: z.string().optional(),
  }),
  /** Opens a tool card. The matching `tool.result` (same `callId`) closes it in place. */
  event('tool.call', {
    callId: IdSchema,
    name: ToolNameSchema,
    /** Short human label, e.g. "Read notes.txt". */
    label: z.string().min(1),
    /** Key inputs, with secrets already redacted by the loop. */
    args: JsonObjectSchema,
    /** The model's optional ~10-word reason. */
    reason: z.string().optional(),
    stepId: IdSchema.optional(),
  }),
  event('tool.result', {
    callId: IdSchema,
    status: z.enum(['ok', 'error', 'denied', 'cancelled']),
    /** Short result line for the card, not the full content. */
    summary: z.string(),
    /** Paths a search found, for a compact list on the card (a few dozen at most). */
    paths: z.array(z.string().max(1000)).max(50).optional(),
    /**
     * Pages a tool found or opened (a search's results, a page that was read), for the answer's
     * source list. A few dozen at most; the runtime numbers them, the tool does not.
     */
    links: z
      .array(z.strictObject({ url: z.string().max(2000), title: z.string().max(300).optional() }))
      .max(50)
      .optional(),
    /** Which source answered, for a search (`tavily`, `browser`, `wikipedia`): a small badge on the card. */
    source: z
      .string()
      .regex(/^[a-z0-9-]{1,40}$/)
      .optional(),
    untrusted: z.boolean(),
    durationMs: z.number().nonnegative(),
    error: ToolErrorSchema.optional(),
  }),
  /** One line of narration, built from templates; the model writes none of it. */
  event('progress.note', {
    text: z.string().min(1),
    stepId: IdSchema.optional(),
    /** True for the line that says how the turn was routed (the decision model's pick). */
    routing: z.literal(true).optional(),
    /** On the routing line: who decided, and what they chose, for the chip at the top of the turn. */
    route: RouteRecordSchema.optional(),
    /**
     * The model that runs from this note on, when it is not the one `turn.started` named (a
     * model loaded after a yes, a retry on a larger one). Surfaces show it as the turn's model.
     */
    model: ModelRefSchema.optional(),
  }),
  /**
   * A piece of the reply the model is writing now, sent as it arrives (a few times a second, not
   * once per token). `reset` is true on the first piece of each model request: the draft starts
   * over. The draft is not the answer: a `tool.call` clears it and `final` replaces it.
   */
  event('answer.delta', { text: z.string().min(1), reset: z.literal(true).optional() }),
  /** A question about the goal. Moves the turn to `waiting_input` only if nothing else can run. */
  event('question', { question: QuestionSchema }),
  event('question.answered', { answer: AnswerSchema }),
  /** A permission card for a capability. */
  event('approval.request', { request: ApprovalRequestSchema }),
  event('approval.verdict', { verdict: ApprovalVerdictSchema }),
  /**
   * The context was made smaller before the model call: old tool output condensed and/or the
   * middle of the chat summarized (turns `turnsFrom`-`turnsTo`, which stay in the session log).
   */
  event('context.compacted', {
    numCtx: z.number().int().positive(),
    tokensBefore: z.number().int().nonnegative(),
    tokensAfter: z.number().int().nonnegative(),
    condensedToolOutputs: z.number().int().nonnegative(),
    /** Absent when only tool output was condensed. */
    turnsFrom: z.number().int().positive().optional(),
    turnsTo: z.number().int().positive().optional(),
  }),
  /** A delegated sub-agent; its own events carry `parentId` = this turn. */
  event('subtask.started', {
    subtaskId: IdSchema,
    title: z.string().min(1),
    model: ModelRefSchema,
    stepId: IdSchema.optional(),
  }),
  event('subtask.finished', {
    subtaskId: IdSchema,
    state: TerminalStateSchema,
    summary: z.string(),
  }),
  event('artifact', { artifact: ArtifactSchema }),
  event('turn.state', { state: TurnStateSchema, reason: z.string().optional() }),
  /** The one result. Followed only by the terminal `turn.state`. */
  event('final', { result: TurnResultSchema }),
  event('error', {
    error: SirusErrorDataSchema,
    /** False when the turn cannot continue. */
    recoverable: z.boolean(),
  }),
])

export type TurnEvent = Contract<typeof TurnEventSchema>

export type TurnEventType = TurnEvent['type']

export const TURN_EVENT_TYPES: readonly TurnEventType[] = Object.freeze(
  TurnEventSchema.options.map((option) => option.shape.type.value),
)

/** The event variant for one `type`. */
export type TurnEventOf<Type extends TurnEventType> = Extract<TurnEvent, { readonly type: Type }>

type DistributiveOmit<T, Key extends PropertyKey> = T extends unknown ? Omit<T, Key> : never

/** An event without its envelope: what the loop produces before it is stamped. */
export type TurnEventPayload = DistributiveOmit<TurnEvent, keyof TurnEventEnvelope>

/** The event as it may be saved: an approval card loses the diffs of its items, the rest is as is. */
export function forPersistence(event: TurnEvent): TurnEvent {
  return event.type === 'approval.request'
    ? { ...event, request: withoutDiffs(event.request) }
    : event
}
