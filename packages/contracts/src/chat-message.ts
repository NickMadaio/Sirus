import { z } from 'zod'
import { IdSchema, type Contract } from './primitives.js'
import { ToolCallSchema } from './tool-call.js'
import { ToolNameSchema } from './tool-spec.js'

export const ChatRoleSchema = z.enum(['system', 'user', 'assistant', 'tool'])

export type ChatRole = z.infer<typeof ChatRoleSchema>

export const SystemMessageSchema = z.strictObject({
  role: z.literal('system'),
  content: z.string(),
})

export const UserMessageSchema = z.strictObject({
  role: z.literal('user'),
  content: z.string(),
  /** Base64-encoded images, for vision models only. */
  images: z.array(z.string().min(1)).optional(),
})

export const AssistantMessageSchema = z.strictObject({
  role: z.literal('assistant'),
  content: z.string(),
  /** Thinking text. Thinking models need it sent back alongside their tool calls. */
  thinking: z.string().optional(),
  toolCalls: z.array(ToolCallSchema).optional(),
})

export const ToolMessageSchema = z.strictObject({
  role: z.literal('tool'),
  /** Exactly what the model sees: `ToolResult.content`. */
  content: z.string(),
  toolCallId: IdSchema,
  name: ToolNameSchema,
})

/** One message in a model conversation, discriminated on `role`. */
export const ChatMessageSchema = z.discriminatedUnion('role', [
  SystemMessageSchema,
  UserMessageSchema,
  AssistantMessageSchema,
  ToolMessageSchema,
])

export type ChatMessage = Contract<typeof ChatMessageSchema>
export type SystemMessage = Contract<typeof SystemMessageSchema>
export type UserMessage = Contract<typeof UserMessageSchema>
export type AssistantMessage = Contract<typeof AssistantMessageSchema>
export type ToolMessage = Contract<typeof ToolMessageSchema>
