import {
  SirusError,
  type ChatStats,
  type ProviderChunk,
  type ToolCall,
  type TurnEventPayload,
} from '@sirus/contracts'
import type { ModelReply } from './modes/index.js'
import type { ContentFilter } from './stream-filter.js'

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

export interface StreamOptions {
  /** Picks the visible text out of the raw content, as the call mode writes it. */
  readonly filter: ContentFilter
  readonly now: () => number
  /** The fewest milliseconds between two `answer.delta` events (the first goes at once). */
  readonly minIntervalMs: number
}

interface Pacing {
  readonly filter: ContentFilter
  readonly pending: string
  /** When the last delta went out; undefined before the first. */
  readonly lastAt: number | undefined
}

const deltaEvent = (text: string, first: boolean): TurnEventPayload =>
  first ? { type: 'answer.delta', text, reset: true } : { type: 'answer.delta', text }

/**
 * Like `collectReply`, but also yields `answer.delta` events while the reply is being written:
 * the first piece at once (so the first words show as soon as they exist), then no more than one
 * every `minIntervalMs`, with the tail flushed when the stream ends.
 */
export async function* streamReply(
  stream: AsyncIterable<ProviderChunk>,
  signal: AbortSignal,
  options: StreamOptions,
): AsyncGenerator<TurnEventPayload, ModelReply> {
  let so: Collected = { content: '', thinking: '', toolCalls: [], stats: undefined }
  let pacing: Pacing = { filter: options.filter, pending: '', lastAt: undefined }
  for await (const chunk of stream) {
    if (signal.aborted) break
    so = addChunk(so, chunk)
    if (chunk.type !== 'content') continue
    const step = pacing.filter.feed(chunk.delta)
    pacing = { ...pacing, filter: step.next, pending: pacing.pending + step.text }
    if (pacing.pending === '') continue
    const at = options.now()
    if (pacing.lastAt !== undefined && at - pacing.lastAt < options.minIntervalMs) continue
    yield deltaEvent(pacing.pending, pacing.lastAt === undefined)
    pacing = { ...pacing, pending: '', lastAt: at }
  }
  if (signal.aborted) throw new SirusError('cancelled', 'Cancelled')
  if (pacing.pending !== '') yield deltaEvent(pacing.pending, pacing.lastAt === undefined)
  return so
}
