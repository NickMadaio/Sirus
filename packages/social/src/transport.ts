import { hostOf, isAllowedUrl, isXHost, SOURCE_HOSTS } from './urls.js'
import {
  createSourceLimiter,
  SOURCE_INTERVALS_MS,
  type RequestBudget,
  type SourceLimiter,
} from './limiter.js'
import type { FetchFn, SocialClock, SourceId, WebHit, WebSearchFn } from './types.js'

/** Honest and non-personal: names the product and nothing about the user. */
export const USER_AGENT =
  'SIRUS/0.1 (local assistant; read-only social search)'
const REQUEST_TIMEOUT_MS = 10_000
const MAX_BODY_BYTES = 2_000_000
const MAX_REDIRECTS = 3
const MAX_RETRY_AFTER_MS = 10_000

export interface HttpResponse {
  /** 0 when nothing was fetched: a network error, the request cap, or a blocked host. */
  readonly status: number
  readonly ok: boolean
  readonly text: string
}

export interface Transport {
  /** A throttled GET. Never throws for HTTP or network failures; check `ok`. */
  get(url: string, headers?: Readonly<Record<string, string>>): Promise<HttpResponse>
  /** The injected web search, counted against the budget. Empty when unavailable. */
  webSearch(query: string, limit: number): Promise<readonly WebHit[]>
  /** The hosts fetched so far. */
  contacted(): readonly string[]
  requests(): number
}

export interface TransportFactoryOptions {
  readonly fetch: FetchFn
  readonly clock: SocialClock
  readonly webSearch?: WebSearchFn
  readonly xEnabled: boolean
}

export interface TransportFactory {
  create(source: SourceId, budget: RequestBudget, signal?: AbortSignal): Transport
}

const none: HttpResponse = { status: 0, ok: false, text: '' }

interface ByteReader {
  read(): Promise<{ done: boolean; value?: Uint8Array }>
  cancel(): Promise<void>
}

/** At most `max` bytes of the body, read as a stream; the rest is never downloaded. */
async function readCapped(response: Response, max: number): Promise<string> {
  if (response.body === null) return ''
  const reader = response.body.getReader() as ByteReader
  const chunks: Uint8Array[] = []
  let size = 0
  while (size < max) {
    const { done, value } = await reader.read()
    if (done || value === undefined) break
    const take = value.length > max - size ? value.subarray(0, max - size) : value
    chunks.push(take)
    size += take.length
  }
  await reader.cancel().catch(() => undefined)
  return new TextDecoder().decode(Buffer.concat(chunks))
}

/** A `Retry-After` header as milliseconds; undefined when absent, unreadable or past the cap. */
export function retryDelayMs(header: string | null, now: number): number | undefined {
  if (header === null) return undefined
  const value = header.trim()
  const ms = /^\d+$/.test(value) ? Number(value) * 1000 : Date.parse(value) - now
  return Number.isFinite(ms) && ms >= 0 && ms <= MAX_RETRY_AFTER_MS ? ms : undefined
}

/** One limiter per source for the life of the factory, so limits hold across queries. */
export function createTransportFactory(options: TransportFactoryOptions): TransportFactory {
  const limiters = new Map<SourceId, SourceLimiter>()
  const limiterFor = (source: SourceId): SourceLimiter => {
    const existing = limiters.get(source)
    if (existing !== undefined) return existing
    const made = createSourceLimiter(SOURCE_INTERVALS_MS[source], options.clock)
    limiters.set(source, made)
    return made
  }

  return {
    create(source, budget, signal) {
      const hosts = new Set<string>()
      let count = 0
      const limiter = limiterFor(source)

      const allowed = (url: string): string | undefined => {
        const host = hostOf(url)
        if (host === undefined || (!options.xEnabled && isXHost(host))) return undefined
        return isAllowedUrl(url, SOURCE_HOSTS[source]) ? host : undefined
      }

      /** One request, following up to three redirects and re-checking every hop. */
      const fetchChecked = async (
        first: string,
        headers: Readonly<Record<string, string>>,
        timeout: AbortSignal,
      ): Promise<{ response: Response; retryAfter: string | null } | undefined> => {
        let url = first
        for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
          const host = allowed(url)
          if (host === undefined) return undefined
          hosts.add(host)
          const response = await options.fetch(url, {
            headers: { 'User-Agent': USER_AGENT, ...headers },
            signal: signal === undefined ? timeout : AbortSignal.any([signal, timeout]),
            redirect: 'manual',
          })
          const location = response.headers.get('location')
          if (response.status < 300 || response.status >= 400 || location === null) {
            return { response, retryAfter: response.headers.get('retry-after') }
          }
          await response.body?.cancel().catch(() => undefined)
          url = new URL(location, url).toString()
        }
        return undefined
      }

      const fetchOnce = async (
        url: string,
        headers: Readonly<Record<string, string>>,
      ): Promise<{ response: HttpResponse; retryAfter: string | null }> => {
        try {
          const result = await fetchChecked(url, headers, AbortSignal.timeout(REQUEST_TIMEOUT_MS))
          if (result === undefined) return { response: none, retryAfter: null }
          const { response } = result
          const text = await readCapped(response, MAX_BODY_BYTES)
          const reply = { status: response.status, ok: response.ok, text }
          return { response: reply, retryAfter: result.retryAfter }
        } catch {
          return { response: none, retryAfter: null }
        }
      }

      /** Runs inside the limiter. A 429 with a short Retry-After is retried once. */
      const attempt = async (
        url: string,
        headers: Readonly<Record<string, string>>,
      ): Promise<HttpResponse> => {
        signal?.throwIfAborted()
        if (!budget.take()) return none
        count += 1
        const first = await fetchOnce(url, headers)
        const delay =
          first.response.status === 429
            ? retryDelayMs(first.retryAfter, options.clock.now())
            : undefined
        if (delay === undefined) return first.response
        await options.clock.sleep(delay, signal)
        if (!budget.take()) return first.response
        count += 1
        return (await fetchOnce(url, headers)).response
      }

      return {
        async get(url, headers = {}) {
          if (allowed(url) === undefined) return none
          try {
            return await limiter.run(() => attempt(url, headers), signal)
          } catch {
            return none
          }
        },
        async webSearch(query, limit) {
          const search = options.webSearch
          if (search === undefined) return []
          try {
            return await limiter.run(async () => {
              signal?.throwIfAborted()
              if (!budget.take()) return []
              hosts.add('web search')
              count += 1
              return search(query, signal === undefined ? { limit } : { limit, signal })
            }, signal)
          } catch {
            return []
          }
        },
        contacted: () => [...hosts],
        requests: () => count,
      }
    },
  }
}
