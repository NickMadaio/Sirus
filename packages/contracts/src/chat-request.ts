import { z } from 'zod'
import { ChatMessageSchema } from './chat-message.js'
import { JsonSchemaObjectSchema, type Contract } from './primitives.js'
import { ToolSpecSchema } from './tool-spec.js'

/** Thinking control: on/off, or a level for models that only take levels (e.g. gpt-oss). */
export const ThinkSchema = z.union([z.boolean(), z.enum(['low', 'medium', 'high'])])

export type Think = z.infer<typeof ThinkSchema>

/**
 * Constrained output: `'json'` for any valid JSON, or a JSON Schema with an
 * object root. JSON call mode sends `format` without `tools`.
 */
export const OutputFormatSchema = z.union([z.literal('json'), JsonSchemaObjectSchema])

export type OutputFormat = Contract<typeof OutputFormatSchema>

/** One model call, independent of the runtime that serves it. */
export const ChatRequestSchema = z.strictObject({
  model: z.string().min(1),
  messages: z.array(ChatMessageSchema).min(1),
  tools: z.array(ToolSpecSchema).optional(),
  format: OutputFormatSchema.optional(),
  think: ThinkSchema.optional(),
  /**
   * Context window in tokens. Required: SIRUS always sends it, because a
   * runtime's default depends on the machine and changing it forces a reload.
   */
  numCtx: z.number().int().positive(),
  /** Seconds to keep the model loaded after the call: -1 forever, 0 unload now. */
  keepAlive: z.number().int().min(-1).optional(),
  /** Cap on generated tokens (Ollama `num_predict`, OpenAI `max_tokens`). */
  maxTokens: z.number().int().positive().optional(),
  temperature: z.number().min(0).max(2).optional(),
  seed: z.number().int().optional(),
})

export type ChatRequest = Contract<typeof ChatRequestSchema>
