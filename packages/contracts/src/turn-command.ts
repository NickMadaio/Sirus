import { z } from 'zod'
import { ApprovalVerdictSchema } from './approval.js'
import { PlanStepSchema } from './plan.js'
import { IdSchema, IsoTimestampSchema, type Contract } from './primitives.js'
import { AnswerSchema } from './question.js'

const TurnCommandEnvelopeSchema = z.strictObject({ turnId: IdSchema, ts: IsoTimestampSchema })

// `Type` must be generic so `z.literal` keeps the literal type for the discriminated union.
// eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters
function command<Type extends string, Shape extends z.ZodRawShape>(type: Type, shape: Shape) {
  return TurnCommandEnvelopeSchema.extend({ type: z.literal(type), ...shape })
}

/**
 * What a surface (or ORION) sends into a running turn. Steering messages and
 * plan edits are queued and applied at the next step boundary.
 */
export const TurnCommandSchema = z.discriminatedUnion('type', [
  command('message', { text: z.string().min(1) }),
  command('answer', { answer: AnswerSchema }),
  command('approval.decision', { verdict: ApprovalVerdictSchema }),
  command('plan.edit', {
    /** A typed instruction, e.g. "skip the pricing part". */
    instruction: z.string().min(1).optional(),
    /** The remaining steps after deleting or reordering. */
    steps: z.array(PlanStepSchema).min(1).optional(),
  }).refine((edit) => edit.instruction !== undefined || edit.steps !== undefined, {
    error: 'a plan edit needs an instruction or steps',
  }),
  command('pause', {}),
  command('resume', {}),
  command('cancel', { reason: z.string().optional() }),
  /** The user takes over the browser or app (login, CAPTCHA). */
  command('takeover.begin', {}),
  /** Hand back; SIRUS looks at the screen again before continuing. */
  command('takeover.end', {}),
])

export type TurnCommand = Contract<typeof TurnCommandSchema>

export type TurnCommandType = TurnCommand['type']

export const TURN_COMMAND_TYPES: readonly TurnCommandType[] = Object.freeze(
  TurnCommandSchema.options.map((option) => option.shape.type.value),
)
