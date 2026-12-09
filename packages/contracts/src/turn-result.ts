import { z } from 'zod'
import { SourceSchema } from './artifact.js'
import { IdSchema, type Contract } from './primitives.js'

/** How a turn ended. Every ending is reported honestly in the result. */
export const TURN_ENDINGS = [
  'answered',
  'step_cap',
  'loop_detected',
  'denied',
  'failed',
  'cancelled',
] as const

export const TurnEndingSchema = z.enum(TURN_ENDINGS)

export type TurnEnding = z.infer<typeof TurnEndingSchema>

const count = z.number().int().nonnegative()

/** What a turn did, in numbers. */
export const TurnStatsSchema = z.strictObject({
  steps: count,
  toolCalls: count,
  repairs: count,
  promptTokens: count,
  evalTokens: count,
  durationMs: z.number().nonnegative(),
})

export type TurnStats = Contract<typeof TurnStatsSchema>

/** The one result of a turn, in display order. */
export const TurnResultSchema = z.strictObject({
  /** 3-6 lines, written by the model. */
  summary: z.string(),
  /** Artifacts already sent as `artifact` events, in display order. */
  artifactIds: z.array(IdSchema),
  /** Numbered 1..n in order. */
  sources: z
    .array(SourceSchema)
    .refine((sources) => sources.every((source, index) => source.n === index + 1), {
      error: 'sources are numbered 1..n in order',
    }),
  assumptions: z.array(z.string()),
  couldNotDo: z.array(z.string()),
  ending: TurnEndingSchema,
  stats: TurnStatsSchema,
})

export type TurnResult = Contract<typeof TurnResultSchema>
