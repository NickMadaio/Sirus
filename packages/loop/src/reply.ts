import { SirusError, type ChatStats, type ProviderChunk, type ToolCall } from '@sirus/contracts'
import type { ModelReply } from './modes/index.js'

interface Collected {
  readonly content: string
  readonly thinking: string
  readonly toolCalls: readonly ToolCall[]
  readonly stats: ChatStats | undefined
}

function addChunk(so: Collected, chunk: ProviderChunk): Collected {
  switch (chunk.type) {
    case 'content':
      return { ...so, content: so.content + chunk.delta }
    case 'thinking':
      return { ...so, thinking: so.thinking + chunk.delta }
    case 'toolCalls':
      return { ...so, toolCalls: [...so.toolCalls, ...chunk.calls] }
    case 'done':
      return { ...so, stats: chunk.stats }
  }
}

/**
 * Read a provider stream to the end and return the whole reply. Stops at once
 * (closing the stream) when `signal` aborts, with a `cancelled` error.
 */
export async function collectReply(
  stream: AsyncIterable<ProviderChunk>,
  signal: AbortSignal,
): Promise<ModelReply> {
  let so: Collected = { content: '', thinking: '', toolCalls: [], stats: undefined }
  for await (const chunk of stream) {
    if (signal.aborted) break
    so = addChunk(so, chunk)
  }
  if (signal.aborted) throw new SirusError('cancelled', 'Cancelled')
  return so
}
