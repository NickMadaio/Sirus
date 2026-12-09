import type { ChatMessage, ChatRequest, ToolSpec } from '@sirus/contracts'

type Wire = Readonly<Record<string, unknown>>

function userContent(message: Extract<ChatMessage, { role: 'user' }>): unknown {
  if (message.images === undefined) return message.content
  return [
    { type: 'text', text: message.content },
    ...message.images.map((image) => ({
      type: 'image_url',
      image_url: { url: `data:image/png;base64,${image}` },
    })),
  ]
}

function toWireMessage(message: ChatMessage): Wire {
  switch (message.role) {
    case 'system':
      return { role: 'system', content: message.content }
    case 'user':
      return { role: 'user', content: userContent(message) }
    case 'tool':
      return { role: 'tool', tool_call_id: message.toolCallId, content: message.content }
    case 'assistant':
      return {
        role: 'assistant',
        content: message.content,
        ...(message.toolCalls === undefined
          ? {}
          : {
              tool_calls: message.toolCalls.map((call) => ({
                id: call.id,
                type: 'function',
                function: { name: call.name, arguments: JSON.stringify(call.arguments) },
              })),
            }),
      }
  }
}

function toWireTool(tool: ToolSpec): Wire {
  return {
    type: 'function',
    function: { name: tool.name, description: tool.description, parameters: tool.parameters },
  }
}

function responseFormat(format: NonNullable<ChatRequest['format']>): Wire {
  if (format === 'json') return { type: 'json_object' }
  return { type: 'json_schema', json_schema: { name: 'response', schema: format } }
}

/**
 * Build the `/v1/chat/completions` body.
 *
 * Ignored on purpose: `numCtx` (llama-server and LM Studio fix the context
 * when the model is launched or loaded, so a per-request value does nothing),
 * `keepAlive` (the server decides residency) and `think` (no portable switch).
 */
export function buildOpenAIBody(request: ChatRequest): Wire {
  return {
    model: request.model,
    messages: request.messages.map(toWireMessage),
    stream: true,
    stream_options: { include_usage: true },
    ...(request.tools === undefined || request.tools.length === 0
      ? {}
      : { tools: request.tools.map(toWireTool) }),
    ...(request.format === undefined ? {} : { response_format: responseFormat(request.format) }),
    ...(request.temperature === undefined ? {} : { temperature: request.temperature }),
    ...(request.seed === undefined ? {} : { seed: request.seed }),
    ...(request.maxTokens === undefined ? {} : { max_tokens: request.maxTokens }),
  }
}
