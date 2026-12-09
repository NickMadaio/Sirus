import type { ChatMessage } from '@sirus/contracts'

/** One finished exchange: the question, optionally a tool call with its result, the answer. */
export function exchange(
  n: number,
  options: { readonly tool?: string; readonly answer?: string } = {},
): readonly ChatMessage[] {
  const callId = `call_${String(n)}`
  const tools: readonly ChatMessage[] =
    options.tool === undefined
      ? []
      : [
          {
            role: 'assistant',
            content: '',
            toolCalls: [
              { id: callId, name: 'read_file', arguments: { path: `f${String(n)}.txt` } },
            ],
          },
          { role: 'tool', content: options.tool, toolCallId: callId, name: 'read_file' },
        ]
  return [
    { role: 'user', content: `question ${String(n)}` },
    ...tools,
    { role: 'assistant', content: options.answer ?? `answer ${String(n)}` },
  ]
}

/** `count` exchanges, numbered from `first`. */
export function chat(
  count: number,
  first = 1,
  options: { readonly tool?: string } = {},
): readonly ChatMessage[] {
  return Array.from({ length: count }, (_, i) => exchange(first + i, options)).flat()
}
