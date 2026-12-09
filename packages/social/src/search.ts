import { clusterItems } from './cluster.js'
import { dedupeScored } from './dedupe.js'
import { createBudget } from './limiter.js'
import { rankItems } from './scoring.js'
import { createHnSource } from './hn.js'
import { createRedditSource } from './reddit.js'
import { createTransportFactory, type Transport } from './transport.js'
import { createXSource } from './x.js'
import { createYoutubeSource } from './youtube.js'
import {
  systemClock,
  type FetchFn,
  type SocialClock,
  type SocialItem,
  type SocialResult,
  type SocialSource,
  type SourceId,
  type SourceReport,
  type WebSearchFn,
} from './types.js'

export const DEFAULT_MAX_REQUESTS = 16
export const DEFAULT_LIMIT = 8

export interface SocialConfig {
  readonly fetch: FetchFn
  /** Used for the Reddit `site:` fallback, YouTube discovery and X. Without it those routes are off. */
  readonly webSearch?: WebSearchFn
  readonly clock?: SocialClock
  /** X is off unless `enabled` is true. Off means x.com and twitter.com are never contacted. */
  readonly x?: { readonly enabled: boolean }
  /** The most requests (fetches and web searches) one query may spend. */
  readonly maxRequestsPerQuery?: number
}

export interface SocialSearchOptions {
  readonly sources?: readonly SourceId[]
  readonly since?: Date
  /** Results to ask each source for. */
  readonly limit?: number
  readonly signal?: AbortSignal
}

export interface SocialSearch {
  /** The sources a query uses when none are named. */
  defaultSources(): readonly SourceId[]
  search(query: string, options?: SocialSearchOptions): Promise<SocialResult>
}

function buildSource(id: SourceId, transport: Transport, clock: SocialClock): SocialSource {
  switch (id) {
    case 'hn':
      return createHnSource(transport)
    case 'reddit':
      return createRedditSource(transport, () => clock.now())
    case 'youtube':
      return createYoutubeSource(transport)
    case 'x':
      return createXSource(transport)
  }
}

interface Outcome {
  readonly items: readonly SocialItem[]
  readonly report: SourceReport
}

function disabled(source: SourceId): Outcome {
  const report: SourceReport = {
    source,
    status: 'disabled',
    count: 0,
    requests: 0,
    contacted: [],
    detail: 'X is off; enable it in the social settings to use it',
  }
  return { items: [], report }
}

async function runSource(
  source: SocialSource,
  transport: Transport,
  query: string,
  options: Required<Pick<SocialSearchOptions, 'limit'>> & SocialSearchOptions,
): Promise<Outcome> {
  const base = (): Pick<SourceReport, 'source' | 'requests' | 'contacted'> => ({
    source: source.id,
    requests: transport.requests(),
    contacted: transport.contacted(),
  })
  try {
    const items = await source.search(query, {
      limit: options.limit,
      ...(options.since === undefined ? {} : { since: options.since }),
      ...(options.signal === undefined ? {} : { signal: options.signal }),
    })
    return { items, report: { ...base(), status: 'ok', count: items.length } }
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    return { items: [], report: { ...base(), status: 'failed', count: 0, detail } }
  }
}

export function createSocialSearch(config: SocialConfig): SocialSearch {
  const clock = config.clock ?? systemClock
  const xEnabled = config.x?.enabled === true
  const factory = createTransportFactory({
    fetch: config.fetch,
    clock,
    xEnabled,
    ...(config.webSearch === undefined ? {} : { webSearch: config.webSearch }),
  })
  const defaults: readonly SourceId[] = xEnabled
    ? ['hn', 'reddit', 'youtube', 'x']
    : ['hn', 'reddit', 'youtube']

  return {
    defaultSources: () => defaults,
    async search(query, options = {}) {
      const budget = createBudget(config.maxRequestsPerQuery ?? DEFAULT_MAX_REQUESTS)
      const wanted = [...new Set(options.sources ?? defaults)]
      const limit = options.limit ?? DEFAULT_LIMIT
      const outcomes = await Promise.all(
        wanted.map((id) => {
          if (id === 'x' && !xEnabled) return Promise.resolve(disabled(id))
          const transport = factory.create(id, budget, options.signal)
          return runSource(buildSource(id, transport, clock), transport, query, {
            ...options,
            limit,
          })
        }),
      )
      const ranked = rankItems(
        outcomes.flatMap((o) => o.items),
        query,
        clock.now(),
      ).filter((scored) => scored.relevance > 0)
      const clusters = clusterItems(dedupeScored(ranked), query)
      return { query, clusters, reports: outcomes.map((o) => o.report), requests: budget.used() }
    },
  }
}
