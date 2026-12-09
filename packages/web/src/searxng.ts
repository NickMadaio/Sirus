import { z } from 'zod'
import { SirusError } from '@sirus/contracts'
import { fetchJson } from './http-json.js'
import type { FetchFn, SearchProvider, SearchResult, TimeRange } from './types.js'

const SearxngResponseSchema = z.object({
  results: z.array(
    z.object({
      title: z.string().optional(),
      url: z.string(),
      content: z.string().optional(),
      engine: z.string().optional(),
      publishedDate: z.string().nullish(),
    }),
  ),
})

/** Where to look when no URL is configured. */
export const SEARXNG_PROBE_URLS = ['http://127.0.0.1:8888', 'http://127.0.0.1:8080'] as const
const PROBE_TIMEOUT_MS = 1500
const SEARCH_TIMEOUT_MS = 10_000

export interface SearxngOptions {
  readonly baseUrl: string
  readonly fetch: FetchFn
}

function searchUrl(baseUrl: string, query: string, timeRange: TimeRange | undefined): string {
  const url = new URL('/search', baseUrl)
  url.searchParams.set('format', 'json')
  url.searchParams.set('q', query)
  if (timeRange !== undefined) url.searchParams.set('time_range', timeRange)
  return url.toString()
}

export function createSearxngProvider(options: SearxngOptions): SearchProvider {
  return {
    id: 'searxng',
    async search(query, { limit, timeRange, signal }) {
      const body = await fetchJson({
        fetch: options.fetch,
        url: searchUrl(options.baseUrl, query, timeRange),
        timeoutMs: SEARCH_TIMEOUT_MS,
        label: 'SearXNG',
        ...(signal === undefined ? {} : { signal }),
      })
      const parsed = SearxngResponseSchema.safeParse(body)
      if (!parsed.success) {
        throw new SirusError('provider_unreachable', 'SearXNG returned an unexpected response.')
      }
      return parsed.data.results.slice(0, limit * 2).map(toResult)
    },
  }
}

function toResult(row: z.infer<typeof SearxngResponseSchema>['results'][number]): SearchResult {
  return {
    title: row.title === undefined || row.title === '' ? row.url : row.title,
    url: row.url,
    snippet: row.content ?? '',
    ...(row.engine === undefined || row.engine === '' ? {} : { engine: row.engine }),
    ...(row.publishedDate == null || row.publishedDate === ''
      ? {}
      : { publishedAt: row.publishedDate }),
  }
}

export interface DetectSearxngOptions {
  readonly fetch: FetchFn
  /** A configured URL; when given, only it is tried. */
  readonly url?: string
  readonly signal?: AbortSignal
}

/** Find a running SearXNG: the configured URL, else 127.0.0.1:8888 then :8080. Undefined when none answers. */
export async function detectSearxng(
  options: DetectSearxngOptions,
): Promise<SearchProvider | undefined> {
  const candidates = options.url === undefined ? SEARXNG_PROBE_URLS : [options.url]
  for (const baseUrl of candidates) {
    if (await probe(baseUrl, options)) {
      return createSearxngProvider({ baseUrl, fetch: options.fetch })
    }
  }
  return undefined
}

async function probe(baseUrl: string, options: DetectSearxngOptions): Promise<boolean> {
  try {
    const body = await fetchJson({
      fetch: options.fetch,
      url: searchUrl(baseUrl, 'test', undefined),
      timeoutMs: PROBE_TIMEOUT_MS,
      label: 'SearXNG',
      ...(options.signal === undefined ? {} : { signal: options.signal }),
    })
    return SearxngResponseSchema.safeParse(body).success
  } catch {
    return false
  }
}
