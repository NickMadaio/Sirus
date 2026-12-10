import { z } from 'zod'
import { SirusError } from '@sirus/contracts'
import { fetchJson } from './http-json.js'
import type { FetchFn, SearchProvider, SearchResult, TimeRange } from './types.js'

/** Exa search: `POST https://api.exa.ai/search` (https://docs.exa.ai/reference/search). Keyed. */
const EXA_URL = 'https://api.exa.ai/search'
const TIMEOUT_MS = 10_000
const SNIPPET_CHARS = 500
const DAY_MS = 86_400_000
const RANGE_DAYS: Readonly<Record<TimeRange, number>> = { day: 1, week: 7, month: 30, year: 365 }

const ExaSchema = z.object({
  results: z.array(
    z.object({
      title: z.string().nullish(),
      url: z.string(),
      publishedDate: z.string().nullish(),
      highlights: z.array(z.string()).nullish(),
      text: z.string().nullish(),
    }),
  ),
})

export interface ExaOptions {
  /** Passed in by the caller from its own config; never read from disk here. */
  readonly apiKey: string
  readonly fetch: FetchFn
  readonly now?: () => number
}

export function createExaProvider(options: ExaOptions): SearchProvider {
  if (options.apiKey.trim() === '') throw new SirusError('validation', 'Exa needs an API key.')
  const now = options.now ?? (() => Date.now())
  return {
    id: 'exa',
    async search(query, { limit, timeRange, signal }) {
      const since =
        timeRange === undefined
          ? {}
          : { startPublishedDate: new Date(now() - RANGE_DAYS[timeRange] * DAY_MS).toISOString() }
      const body = await fetchJson({
        fetch: options.fetch,
        url: EXA_URL,
        init: {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-api-key': options.apiKey },
          body: JSON.stringify({
            query,
            type: 'auto',
            numResults: limit,
            contents: { highlights: { maxCharacters: SNIPPET_CHARS } },
            ...since,
          }),
        },
        timeoutMs: TIMEOUT_MS,
        label: 'Exa',
        ...(signal === undefined ? {} : { signal }),
      })
      const parsed = ExaSchema.safeParse(body)
      if (!parsed.success) {
        throw new SirusError('provider_unreachable', 'Exa returned an unexpected response.')
      }
      return parsed.data.results.map(toResult)
    },
  }
}

function toResult(row: z.infer<typeof ExaSchema>['results'][number]): SearchResult {
  const snippet = (row.highlights ?? []).join(' ') || (row.text ?? '').slice(0, SNIPPET_CHARS)
  return {
    title: row.title == null || row.title === '' ? row.url : row.title,
    url: row.url,
    snippet,
    engine: 'exa',
    ...(row.publishedDate == null ? {} : { publishedAt: row.publishedDate }),
  }
}
