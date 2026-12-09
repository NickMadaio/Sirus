import type { ChatMessage } from '@sirus/contracts'

/** One message is cut to this many characters when it is shown to a summarizer. */
export const MAX_MESSAGE_CHARS = 2000

function clip(text: string): string {
  return text.length <= MAX_MESSAGE_CHARS ? text : `${text.slice(0, MAX_MESSAGE_CHARS)} [cut]`
}

/** One message as a line of plain text for a summarizer. */
export function renderMessage(message: ChatMessage): string {
  switch (message.role) {
    case 'user':
      return `User: ${clip(message.content)}`
    case 'system':
      return `System: ${clip(message.content)}`
    case 'tool':
      return `Tool result (${message.name}): ${clip(message.content)}`
    case 'assistant': {
      const calls = (message.toolCalls ?? []).map(
        (call) => `Assistant called ${call.name}(${clip(JSON.stringify(call.arguments))})`,
      )
      const said = message.content === '' ? [] : [`Assistant: ${clip(message.content)}`]
      return [...said, ...calls].join('\n')
    }
  }
}

export function renderTranscript(messages: readonly ChatMessage[]): string {
  return messages
    .map(renderMessage)
    .filter((line) => line !== '')
    .join('\n\n')
}
