import type { FetchLike } from '@sirus/provider'

/** How long setup waits for a local service to answer. They are on this machine or not there. */
export const DETECT_TIMEOUT_MS = 1500

/** GET a URL and parse JSON; `undefined` for any failure (down, slow, not JSON, not 2xx). */
export async function getJson(
  fetch: FetchLike,
  url: string,
  timeoutMs: number = DETECT_TIMEOUT_MS,
): Promise<unknown> {
  try {
    const response = await fetch(url, {
      method: 'GET',
      signal: AbortSignal.timeout(timeoutMs),
    })
    if (!response.ok) return undefined
    return await response.json()
  } catch {
    return undefined
  }
}

/** True when a URL answers 2xx. The body is not read. */
export async function answers(
  fetch: FetchLike,
  url: string,
  timeoutMs: number = DETECT_TIMEOUT_MS,
): Promise<boolean> {
  try {
    const response = await fetch(url, { method: 'GET', signal: AbortSignal.timeout(timeoutMs) })
    return response.ok
  } catch {
    return false
  }
}
