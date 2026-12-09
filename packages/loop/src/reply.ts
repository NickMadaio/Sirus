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
  /** The next delta starts the draft over (what was shown turned out to be reasoning). */
  readonly restart: boolean
}

const deltaEvent = (text: string, restart: boolean): TurnEventPayload =>
  restart ? { type: 'answer.delta', text, reset: true } : { type: 'answer.delta', text }

/** What a wait for the next chunk came to: the chunk, or the window for waiting words ran out. */
type Raced<T> = { readonly chunk: IteratorResult<T> } | { readonly timeout: true }

async function raceWindow<T>(next: Promise<IteratorResult<T>>, ms: number | undefined) {
  if (ms === undefined) return { chunk: await next } as Raced<T>
  let timer: ReturnType<typeof setTimeout> | undefined
  const window = new Promise<Raced<T>>((resolve) => {
    timer = setTimeout(() => {
      resolve({ timeout: true })
    }, ms)
  })
  try {
    return await Promise.race([next.then((chunk): Raced<T> => ({ chunk })), window])
  } finally {
    clearTimeout(timer)
  }
}

/** Send the waiting words (if any) and note when. */
function* flush(pacing: Pacing, at: number): Generator<TurnEventPayload, Pacing> {
  if (pacing.pending === '') return pacing
  yield deltaEvent(pacing.pending, pacing.restart || pacing.lastAt === undefined)
  return { ...pacing, pending: '', lastAt: at, restart: false }
}

/**
 * Like `collectReply`, but also yields `answer.delta` events while the reply is being written:
 * the first piece at once (so the first words show as soon as they exist), then no more than one
 * every `minIntervalMs`. Words held back by that window are sent when it ends even if no chunk
 * follows, and the tail is flushed when the stream ends. A clock that steps backwards never
 * holds words back.
 */
export async function* streamReply(
  stream: AsyncIterable<ProviderChunk>,
  signal: AbortSignal,
  options: StreamOptions,
): AsyncGenerator<TurnEventPayload, ModelReply> {
  let so: Collected = { content: '', thinking: '', toolCalls: [], stats: undefined }
  let pacing: Pacing = { filter: options.filter, pending: '', lastAt: undefined, restart: false }
  let waitMs: number | undefined
  const iterator = stream[Symbol.asyncIterator]()
  let next = iterator.next()
  let ended = false
  try {
    for (;;) {
      const raced = await raceWindow(next, pacing.pending === '' ? undefined : waitMs)
      if ('timeout' in raced) {
        pacing = yield* flush(pacing, (pacing.lastAt ?? 0) + options.minIntervalMs)
        continue
      }
      if (raced.chunk.done === true) {
        ended = true
        break
      }
      if (signal.aborted) break
      const chunk = raced.chunk.value
      so = addChunk(so, chunk)
      if (chunk.type === 'content') {
        const step = pacing.filter.feed(chunk.delta)
        const dropped = step.restart === true
        pacing = {
          ...pacing,
          filter: step.next,
          pending: (dropped ? '' : pacing.pending) + step.text,
          restart: pacing.restart || dropped,
        }
        const at = options.now()
        const elapsed = pacing.lastAt === undefined ? undefined : at - pacing.lastAt
        if (
          pacing.pending !== '' &&
          (elapsed === undefined || elapsed < 0 || elapsed >= options.minIntervalMs)
        ) {
          pacing = yield* flush(pacing, at)
        }
        waitMs = elapsed === undefined ? undefined : Math.max(0, options.minIntervalMs - elapsed)
      }
      next = iterator.next()
    }
  } finally {
    if (!ended) await iterator.return?.()
  }
  if (signal.aborted) throw new SirusError('cancelled', 'Cancelled')
  pacing = { ...pacing, pending: pacing.pending + pacing.filter.finish() }
  yield* flush(pacing, 0)
  return so
}
