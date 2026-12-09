import { z } from 'zod'
import { JsonSchemaObjectSchema, type Contract } from './primitives.js'

/**
 * A tool name the model sees. Short, starts with a letter, and limited to
 * characters every runtime's tool-call parser accepts.
 */
export const ToolNameSchema = z
  .string()
  .regex(/^[A-Za-z][A-Za-z0-9_.-]{0,63}$/, 'letters, digits, _ . - only; 64 chars max')

/** What the model is told about a tool: name, one-line description, JSON Schema params. */
export const ToolSpecSchema = z.strictObject({
  name: ToolNameSchema,
  /** Keep it under about 25 words: small models read every one. */
  description: z.string().min(1),
  parameters: JsonSchemaObjectSchema,
})

export type ToolSpec = Contract<typeof ToolSpecSchema>
