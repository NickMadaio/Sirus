import { SirusError, isSirusError } from '@sirus/contracts'
import type { FetchFn } from './types.js'

export const BROWSER_USER_AGENT =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'
export const MAX_BODY_BYTES = 5 * 1024 * 1024
export const FETCH_TIMEOUT_MS = 15_000

export type BodyKind = 'html' | 'text' | 'pdf' | 'other'

export interface FetchResult {
  readonly url: string
  readonly finalUrl: string
  readonly status: number
  /** Lower-case media type without parameters; empty when absent. */
  readonly contentType: string
  readonly kind: BodyKind
  /** Decoded text for html and text; empty for pdf and other. */
  readonly body: string
  /** True when the body hit the size cap and was cut. */
  readonly truncated: boolean
}

/** Returns why a URL must not be fetched (checked at every redirect hop), or undefined if it may be. */
export type UrlGuard = (url: string) => string | undefined | Promise<string | undefined>

export const MAX_REDIRECTS = 5

export interface FetchPageOptions {
  readonly fetch: FetchFn
  /**
   * Checked against every redirect target, so a public page cannot bounce the reader onto
   * localhost or the private network. When set, redirects are followed here, not by `fetch`.
   * A refused hop throws `policy_denied`.
   */
  readonly guard?: UrlGuard
  readonly signal?: AbortSignal
  readonly maxBytes?: number
  readonly timeoutMs?: number
}

export function sniffKind(contentType: string, head: string): BodyKind {
  if (contentType === 'application/pdf' || head.startsWith('%PDF-')) return 'pdf'
  if (contentType === 'text/html' || contentType === 'application/xhtml+xml') return 'html'
  if (contentType.startsWith('text/') || contentType === 'application/json') return 'text'
  if (contentType === '' && /^\s*(<!doctype html|<html)/i.test(head)) return 'html'
  return 'other'
}

function charsetOf(header: string): string {
  return /charset=["']?([\w-]+)/i.exec(header)?.[1] ?? 'utf-8'
}

async function readCapped(
  response: Response,
  maxBytes: number,
): Promise<{ bytes: Uint8Array; truncated: boolean }> {
  const reader = response.body?.getReader() as ReadableStreamDefaultReader<Uint8Array> | undefined
  if (reader === undefined) return { bytes: new Uint8Array(0), truncated: false }
  const parts: Uint8Array[] = []
  let total = 0
  let truncated = false
  while (total < maxBytes) {
    const { done, value } = await reader.read()
    if (done) break
    const room = maxBytes - total
    parts.push(value.length > room ? value.subarray(0, room) : value)
    total += Math.min(value.length, room)
    if (value.length > room) truncated = true
  }
  if (total >= maxBytes && !truncated) truncated = !(await reader.read()).done
  await reader.cancel().catch(() => undefined)
  return { bytes: Buffer.concat(parts), truncated }
}

function decode(bytes: Uint8Array, header: string): string {
  try {
    return new TextDecoder(charsetOf(header)).decode(bytes)
  } catch {
    return new TextDecoder('utf-8').decode(bytes)
  }
}

/** One GET with a browser-like UA, a timeout and a size cap. Throws `SirusError` on network failure, timeout and cancel. */
export async function fetchPage(url: string, options: FetchPageOptions): Promise<FetchResult> {
  const timeout = AbortSignal.timeout(options.timeoutMs ?? FETCH_TIMEOUT_MS)
  const signal = options.signal === undefined ? timeout : AbortSignal.any([options.signal, timeout])
  try {
    const { response, finalUrl } = await requestFollowing(url, options, signal)
    return await toResult(url, finalUrl, response, options.maxBytes ?? MAX_BODY_BYTES)
  } catch (error) {
    if (isSirusError(error) && error.code === 'policy_denied') throw error
    if (options.signal?.aborted === true) throw new SirusError('cancelled', 'Page read cancelled.')
    if (timeout.aborted) throw new SirusError('timeout', `${url} did not answer in time.`)
    const detail = error instanceof Error ? error.message : String(error)
    throw new SirusError('tool_failed', `Could not fetch ${url}: ${detail}`, { cause: error })
  }
}

const REQUEST_HEADERS = {
  'User-Agent': BROWSER_USER_AGENT,
  Accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.5',
  'Accept-Language': 'en-US,en;q=0.9',
}

function refuse(target: string, reason: string): SirusError {
  return new SirusError('policy_denied', `Redirect to ${target} was not followed: ${reason}`)
}

/** One GET; with a guard, redirects are followed by hand and every hop is checked first. */
async function requestFollowing(
  url: string,
  options: FetchPageOptions,
  signal: AbortSignal,
): Promise<{ readonly response: Response; readonly finalUrl: string }> {
  const { guard } = options
  if (guard === undefined) {
    const response = await options.fetch(url, {
      redirect: 'follow',
      signal,
      headers: REQUEST_HEADERS,
    })
    return { response, finalUrl: response.url === '' ? url : response.url }
  }
  let current = url
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    const response = await options.fetch(current, {
      redirect: 'manual',
      signal,
      headers: REQUEST_HEADERS,
    })
    const location = response.headers.get('location')
    if (response.status < 300 || response.status >= 400 || location === null) {
      return { response, finalUrl: current }
    }
    await response.body?.cancel().catch(() => undefined)
    const target = new URL(location, current).toString()
    const reason = await guard(target)
    if (reason !== undefined) throw refuse(target, reason)
    current = target
  }
  throw new SirusError('tool_failed', `${url} redirected too many times.`)
}

async function toResult(
  url: string,
  finalUrl: string,
  response: Response,
  maxBytes: number,
): Promise<FetchResult> {
  const header = response.headers.get('content-type') ?? ''
  const contentType = header.split(';')[0]?.trim().toLowerCase() ?? ''
  const early = sniffKind(contentType, '')
  if (early === 'pdf' || (early === 'other' && contentType !== '')) {
    await response.body?.cancel().catch(() => undefined)
    return skipped(url, finalUrl, response, contentType, early)
  }
  const { bytes, truncated } = await readCapped(response, maxBytes)
  const head = decode(bytes.subarray(0, 64), header)
  const kind = sniffKind(contentType, head)
  const base = {
    url,
    finalUrl,
    status: response.status,
    contentType,
    kind,
    truncated,
  }
  return { ...base, body: kind === 'html' || kind === 'text' ? decode(bytes, header) : '' }
}

function skipped(
  url: string,
  finalUrl: string,
  response: Response,
  contentType: string,
  kind: BodyKind,
): FetchResult {
  return {
    url,
    finalUrl,
    status: response.status,
    contentType,
    kind,
    body: '',
    truncated: false,
  }
}
