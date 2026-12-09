import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { FetchLike } from './http.js'

/** Test helpers: a fake `fetch` and byte-level stream shaping. Not part of the package API. */

export function fixture(name: string): string {
  return readFileSync(fileURLToPath(new URL(`./__fixtures__/${name}`, import.meta.url)), 'utf8')
}

/** Cut text into byte pieces of `size` (cuts fall mid-line and mid-character). */
export function bytePieces(text: string, size: number): readonly Uint8Array[] {
  const bytes = new TextEncoder().encode(text)
  const pieces: Uint8Array[] = []
  for (let start = 0; start < bytes.length; start += size)
    pieces.push(bytes.slice(start, start + size))
  return pieces
}

export interface StreamOptions {
  readonly status?: number
  /** After the pieces, never close (a stalled runtime). */
  readonly stall?: boolean
  /** Wait this long before the first piece. */
  readonly delayMs?: number
}

function abortError(): DOMException {
  return new DOMException('Aborted', 'AbortError')
}

export function streamResponse(
  pieces: readonly Uint8Array[],
  signal: AbortSignal | null | undefined,
  options: StreamOptions = {},
): Response {
  let index = 0
  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (options.delayMs !== undefined && index === 0) {
        await new Promise((resolve) => setTimeout(resolve, options.delayMs))
      }
      if (signal?.aborted === true) {
        controller.error(abortError())
        return
      }
      const piece = pieces[index]
      if (piece !== undefined) {
        index += 1
        controller.enqueue(piece)
        return
      }
      if (options.stall === true) {
        await new Promise<void>((resolve) => {
          signal?.addEventListener('abort', () => {
            resolve()
          })
        })
        controller.error(abortError())
        return
      }
      controller.close()
    },
  })
  return new Response(stream, { status: options.status ?? 200 })
}

export interface Seen {
  readonly url: string
  readonly init: RequestInit | undefined
}

/** A fake fetch that records calls and answers with `respond`. */
export function fakeFetch(
  respond: (url: string, init: RequestInit | undefined) => Promise<Response> | Response,
): {
  readonly fetch: FetchLike
  readonly calls: Seen[]
} {
  const calls: Seen[] = []
  const fetchImpl: FetchLike = (url, init) => {
    calls.push({ url, init })
    return Promise.resolve(respond(url, init))
  }
  return { fetch: fetchImpl, calls }
}

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

/** A fetch that never answers until aborted. */
export function hangingFetch(): FetchLike {
  return (_url, init) =>
    new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => {
        reject(abortError())
      })
    })
}

export async function collect<T>(iterable: AsyncIterable<T>): Promise<readonly T[]> {
  const items: T[] = []
  for await (const item of iterable) items.push(item)
  return items
}
