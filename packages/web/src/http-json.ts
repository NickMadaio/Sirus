import { SirusError } from '@sirus/contracts'
import type { FetchFn } from './types.js'

export interface JsonRequest {
  readonly fetch: FetchFn
  readonly url: string
  readonly init?: RequestInit
  readonly timeoutMs: number
  readonly signal?: AbortSignal
  /** Used in error messages, e.g. "SearXNG". */
  readonly label: string
}

/** Fetch a URL and parse the body as JSON. Throws `SirusError` on timeout, cancel, HTTP errors and bad JSON. */
export async function fetchJson(request: JsonRequest): Promise<unknown> {
  const { fetch, url, init, timeoutMs, signal, label } = request
  const timeout = AbortSignal.timeout(timeoutMs)
  const combined = signal === undefined ? timeout : AbortSignal.any([signal, timeout])
  try {
    const response = await fetch(url, { ...init, signal: combined })
    if (!response.ok) {
      throw new SirusError('provider_unreachable', `${label} answered HTTP ${response.status}.`)
    }
    return await response.json()
  } catch (error) {
    throw describeFailure(error, label, signal, timeout)
  }
}

function describeFailure(
  error: unknown,
  label: string,
  signal: AbortSignal | undefined,
  timeout: AbortSignal,
): SirusError {
  if (error instanceof SirusError) return error
  if (signal?.aborted === true) return new SirusError('cancelled', `${label} request cancelled.`)
  if (timeout.aborted) return new SirusError('timeout', `${label} did not answer in time.`)
  const detail = error instanceof Error ? error.message : String(error)
  return new SirusError('provider_unreachable', `${label} request failed: ${detail}`, {
    cause: error,
  })
}
