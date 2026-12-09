import type { ChatMessage, ChatRequest, ToolSpec } from '@sirus/contracts'

type Wire = Readonly<Record<string, unknown>>

function toWireMessage(message: ChatMessage): Wire {
  switch (message.role) {
    case 'system':
      return { role: 'system', content: message.content }
    case 'user':
      return message.images === undefined
        ? { role: 'user', content: message.content }
        : { role: 'user', content: message.content, images: message.images }
    case 'tool':
      return { role: 'tool', content: message.content, tool_name: message.name }
    case 'assistant':
      return {
        role: 'assistant',
        content: message.content,
        ...(message.thinking === undefined ? {} : { thinking: message.thinking }),
        ...(message.toolCalls === undefined
          ? {}
          : {
              tool_calls: message.toolCalls.map((call) => ({
                function: { name: call.name, arguments: call.arguments },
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

/**
 * Build the `/api/chat` body. `options.num_ctx` is always present, because
 * Ollama's own default depends on the machine and a different value reloads the model.
 */
export function buildOllamaBody(request: ChatRequest): Wire {
  const options = {
    num_ctx: request.numCtx,
    ...(request.temperature === undefined ? {} : { temperature: request.temperature }),
    ...(request.seed === undefined ? {} : { seed: request.seed }),
    ...(request.maxTokens === undefined ? {} : { num_predict: request.maxTokens }),
  }
  return {
    model: request.model,
    messages: request.messages.map(toWireMessage),
    stream: true,
    options,
    ...(request.tools === undefined || request.tools.length === 0
      ? {}
      : { tools: request.tools.map(toWireTool) }),
    ...(request.format === undefined ? {} : { format: request.format }),
    ...(request.think === undefined ? {} : { think: request.think }),
    ...(request.keepAlive === undefined ? {} : { keep_alive: request.keepAlive }),
  }
}
