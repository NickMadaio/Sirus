import { z } from 'zod'
import type { Contract } from './primitives.js'
import { ToolCallSchema } from './tool-call.js'

/** Why generation stopped, normalised across runtimes. `length` means the context or token cap hit. */
export const DONE_REASONS = ['stop', 'length', 'tool_calls', 'load', 'unload', 'other'] as const

export const DoneReasonSchema = z.enum(DONE_REASONS)

export type DoneReason = z.infer<typeof DoneReasonSchema>

const count = z.number().int().nonnegative()
const millis = z.number().nonnegative()

/** Usage and timing for one call. Runtimes that cannot measure a duration report 0. */
export const ChatStatsSchema = z.strictObject({
  loadDurationMs: millis,
  promptTokens: count,
  evalTokens: count,
  totalDurationMs: millis,
  doneReason: DoneReasonSchema,
  /** Generation time only, for tokens per second. */
  evalDurationMs: millis.optional(),
  /** Prompt processing time only, for prompt tokens per second. */
  promptEvalDurationMs: millis.optional(),
})

export type ChatStats = Contract<typeof ChatStatsSchema>

/**
 * One piece of a streamed model reply. A stream is any number of `content`,
 * `thinking` and `toolCalls` chunks followed by exactly one `done`.
 */
export const ProviderChunkSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('content'), delta: z.string() }),
  z.strictObject({ type: z.literal('thinking'), delta: z.string() }),
  z.strictObject({ type: z.literal('toolCalls'), calls: z.array(ToolCallSchema).min(1) }),
  z.strictObject({ type: z.literal('done'), stats: ChatStatsSchema }),
])

export type ProviderChunk = Contract<typeof ProviderChunkSchema>
