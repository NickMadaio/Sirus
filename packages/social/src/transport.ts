import { hostOf, isXHost } from './urls.js'
import {
  createSourceLimiter,
  SOURCE_INTERVALS_MS,
  type RequestBudget,
  type SourceLimiter,
} from './limiter.js'
import type { FetchFn, SocialClock, SourceId, WebHit, WebSearchFn } from './types.js'

/** Honest and non-personal: names the product and nothing about the user. */
export const USER_AGENT =
  'SIRUS/0.1 (local assistant; read-only social search; +https://github.com/sirus)'
const REQUEST_TIMEOUT_MS = 10_000
const MAX_BODY_CHARS = 2_000_000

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

      const fetchOnce = async (
        url: string,
        headers: Readonly<Record<string, string>>,
      ): Promise<HttpResponse> => {
        const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS)
        try {
          const response = await options.fetch(url, {
            headers: { 'User-Agent': USER_AGENT, ...headers },
            signal: signal === undefined ? timeout : AbortSignal.any([signal, timeout]),
            redirect: 'follow',
          })
          const body = (await response.text()).slice(0, MAX_BODY_CHARS)
          return { status: response.status, ok: response.ok, text: body }
        } catch {
          return none
        }
      }

      return {
        async get(url, headers = {}) {
          const host = hostOf(url)
          if (host === undefined || (!options.xEnabled && isXHost(host))) return none
          if (!budget.take()) return none
          const response = await limiter.run(() => {
            hosts.add(host)
            count += 1
            return fetchOnce(url, headers)
          }, signal)
          return response
        },
        async webSearch(query, limit) {
          if (options.webSearch === undefined || !budget.take()) return []
          hosts.add('web search')
          count += 1
          try {
            return await options.webSearch(
              query,
              signal === undefined ? { limit } : { limit, signal },
            )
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
