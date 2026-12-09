import { z } from 'zod'
import { IdSchema, JsonObjectSchema, type Contract } from './primitives.js'
import { ToolNameSchema } from './tool-spec.js'

/**
 * One tool call, normalised across call modes and runtimes. The provider or
 * parser assigns `id` when the runtime does not (Ollama does not).
 * `arguments` is always a parsed object, never a JSON string.
 */
export const ToolCallSchema = z.strictObject({
  id: IdSchema,
  name: ToolNameSchema,
  arguments: JsonObjectSchema,
})

export type ToolCall = Contract<typeof ToolCallSchema>
