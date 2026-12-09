import { z } from 'zod'
import { SirusError } from '@sirus/contracts'
import { fetchJson } from './http-json.js'
import type { FetchFn, SearchProvider, SearchResult, TimeRange } from './types.js'

const API_TIMEOUT_MS = 10_000

export interface ApiProviderOptions {
  /** Passed in by the caller from its own config; never read from disk here. */
  readonly apiKey: string
  readonly fetch: FetchFn
}

function requireKey(apiKey: string, label: string): void {
  if (apiKey.trim() === '') throw new SirusError('validation', `${label} needs an API key.`)
}

const BraveSchema = z.object({
  web: z
    .object({
      results: z.array(
        z.object({
          title: z.string().optional(),
          url: z.string(),
          description: z.string().optional(),
          page_age: z.string().optional(),
        }),
      ),
    })
    .optional(),
})

const BRAVE_FRESHNESS: Readonly<Record<TimeRange, string>> = {
  day: 'pd',
  week: 'pw',
  month: 'pm',
  year: 'py',
}

/** Brave Search API (keyed; the caller supplies the key). */
export function createBraveProvider(options: ApiProviderOptions): SearchProvider {
  requireKey(options.apiKey, 'Brave Search')
  return {
    id: 'brave',
    async search(query, { limit, timeRange, signal }) {
      const url = new URL('https://api.search.brave.com/res/v1/web/search')
      url.searchParams.set('q', query)
      url.searchParams.set('count', String(limit))
      if (timeRange !== undefined) url.searchParams.set('freshness', BRAVE_FRESHNESS[timeRange])
      const body = await fetchJson({
        fetch: options.fetch,
        url: url.toString(),
        init: {
          headers: { Accept: 'application/json', 'X-Subscription-Token': options.apiKey },
        },
        timeoutMs: API_TIMEOUT_MS,
        label: 'Brave Search',
        ...(signal === undefined ? {} : { signal }),
      })
      const parsed = BraveSchema.safeParse(body)
      if (!parsed.success) {
        throw new SirusError(
          'provider_unreachable',
          'Brave Search returned an unexpected response.',
        )
      }
      return (parsed.data.web?.results ?? []).map((row): SearchResult => ({
        title: row.title ?? row.url,
        url: row.url,
        snippet: row.description ?? '',
        engine: 'brave',
        ...(row.page_age === undefined ? {} : { publishedAt: row.page_age }),
      }))
    },
  }
}

export const TavilySchema = z.object({
  results: z.array(
    z.object({
      title: z.string().optional(),
      url: z.string(),
      content: z.string().optional(),
      published_date: z.string().nullish(),
    }),
  ),
})

/** Tavily search API (keyed; the caller supplies the key). */
export function createTavilyProvider(options: ApiProviderOptions): SearchProvider {
  requireKey(options.apiKey, 'Tavily')
  return {
    id: 'tavily',
    async search(query, { limit, timeRange, signal }) {
      const payload = {
        query,
        max_results: limit,
        ...(timeRange === undefined ? {} : { time_range: timeRange }),
      }
      const body = await fetchJson({
        fetch: options.fetch,
        url: 'https://api.tavily.com/search',
        init: {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${options.apiKey}`,
          },
          body: JSON.stringify(payload),
        },
        timeoutMs: API_TIMEOUT_MS,
        label: 'Tavily',
        ...(signal === undefined ? {} : { signal }),
      })
      const parsed = TavilySchema.safeParse(body)
      if (!parsed.success) {
        throw new SirusError('provider_unreachable', 'Tavily returned an unexpected response.')
      }
      return tavilyResults(parsed.data)
    },
  }
}

/** Tavily's rows in SIRUS's shape (keyed and keyless answers look the same). */
export function tavilyResults(body: z.infer<typeof TavilySchema>): readonly SearchResult[] {
  return body.results.map((row): SearchResult => ({
    title: row.title ?? row.url,
    url: row.url,
    snippet: row.content ?? '',
    engine: 'tavily',
    ...(row.published_date == null ? {} : { publishedAt: row.published_date }),
  }))
}
