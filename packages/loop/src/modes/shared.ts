import type {
  AssistantMessage,
  ChatMessage,
  ChatRequest,
  ToolCall,
  ToolSpec,
} from '@sirus/contracts'
import type { RequestState } from './types.js'

/** The request fields every mode shares; modes add `tools` or `format`. */
export function baseRequest(state: RequestState): Omit<ChatRequest, 'tools' | 'format'> {
  return {
    model: state.model,
    messages: state.messages,
    numCtx: state.numCtx,
    ...(state.keepAlive === undefined ? {} : { keepAlive: state.keepAlive }),
    ...(state.temperature === undefined ? {} : { temperature: state.temperature }),
    ...(state.think === undefined ? {} : { think: state.think }),
  }
}

/** Describe each tool on one line plus its parameters, for modes that put tools in the prompt. */
export function describeTools(tools: readonly ToolSpec[]): string {
  return tools
    .map(
      (tool) =>
        `- ${tool.name}: ${tool.description}\n  parameters: ${JSON.stringify(tool.parameters)}`,
    )
    .join('\n')
}

/** Tool output goes back as a user message in modes with no tool role. */
export function userToolMessage(call: ToolCall, content: string): ChatMessage {
  return { role: 'user', content: `Result of ${call.name}:\n${content}` }
}

/** The assistant message for modes where the raw reply text is the call. */
export function textAssistantMessage(content: string): AssistantMessage {
  return { role: 'assistant', content }
}
