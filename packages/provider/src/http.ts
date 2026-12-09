import { SirusError } from '@sirus/contracts'
import type { z } from 'zod'
import { createGuard } from './guard.js'
import { decodeText, splitLines } from './lines.js'
import type { Timeouts } from './timeouts.js'

/** The slice of `fetch` the adapters use, so tests can pass a fake. */
export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>

export interface HttpCall {
  readonly fetch: FetchLike
  readonly url: string
  readonly init: RequestInit
  readonly signal: AbortSignal | undefined
  readonly timeouts: Timeouts
  /** Turn a non-2xx response into the SirusError to throw. */
  readonly mapStatus: (status: number, body: string) => SirusError
}

/**
 * The default status mapping: 404 means the model is missing; 408/429/502-504 mean busy;
 * any other 5xx (for example Ollama's `500 {"error":"EOF"}` when a Qwen3.5 reply held a
 * `<tool_call>` tag, S1 section 4.2) is an `internal` error that is retryable.
 */
export function mapHttpStatus(status: number, body: string): SirusError {
  const snippet = body.slice(0, 300)
  if (status === 404) {
    return new SirusError('model_not_found', `Not found: ${snippet}`, { details: { status } })
  }
  if (status === 408 || status === 429 || status === 502 || status === 503 || status === 504) {
    return new SirusError(
      'provider_unreachable',
      `Runtime busy or unavailable (HTTP ${String(status)}): ${snippet}`,
      {
        details: { status },
      },
    )
  }
  return new SirusError('internal', `Runtime returned HTTP ${String(status)}: ${snippet}`, {
    retryable: status >= 500,
    details: { status },
  })
}

async function* byteChunks(call: HttpCall): AsyncGenerator<Uint8Array> {
  const guard = createGuard(call.signal)
  try {
    guard.arm(call.timeouts.firstTokenMs, 'first byte')
    const response = await guard.race(call.fetch(call.url, { ...call.init, signal: guard.signal }))
    if (!response.ok) throw call.mapStatus(response.status, await guard.race(response.text()))
    if (response.body === null)
      throw new SirusError('internal', 'The runtime sent an empty response body')
    const reader = response.body.getReader()
    try {
      for (let first = true; ; first = false) {
        if (!first) guard.arm(call.timeouts.idleMs, 'the next chunk')
        const next = await guard.race(reader.read())
        // Only waiting on the runtime counts: the consumer may hold this chunk as long as it likes.
        guard.disarm()
        if (next.done) return
        yield next.value
      }
    } finally {
      reader.cancel().catch(() => undefined)
    }
  } catch (error) {
    throw guard.fail(error)
  } finally {
    guard.dispose()
  }
}

/** POST and stream the reply as lines. Handles abort, the three timeouts and error mapping. */
export function streamLines(call: HttpCall): AsyncGenerator<string> {
  return splitLines(decodeText(byteChunks(call)))
}

/** One JSON request/response, validated with `schema`. Used for the metadata endpoints. */
export async function requestJson<S extends z.ZodType>(
  call: HttpCall,
  schema: S,
): Promise<z.output<S>> {
  const guard = createGuard(call.signal)
  try {
    guard.arm(call.timeouts.connectMs, 'the response')
    const response = await guard.race(call.fetch(call.url, { ...call.init, signal: guard.signal }))
    const text = await guard.race(response.text())
    if (!response.ok) throw call.mapStatus(response.status, text)
    return parseJsonBody(text, schema, call.url)
  } catch (error) {
    throw guard.fail(error)
  } finally {
    guard.dispose()
  }
}

/** Parse and validate one JSON body, with a SirusError that names where it came from. */
export function parseJsonBody<S extends z.ZodType>(
  text: string,
  schema: S,
  source: string,
): z.output<S> {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch (cause) {
    throw new SirusError('internal', `Malformed JSON from ${source}`, {
      cause,
      details: { text: text.slice(0, 300) },
    })
  }
  const parsed = schema.safeParse(raw)
  if (!parsed.success) {
    throw new SirusError(
      'internal',
      `Unexpected response shape from ${source}: ${parsed.error.message}`,
      {
        cause: parsed.error,
      },
    )
  }
  return parsed.data
}
