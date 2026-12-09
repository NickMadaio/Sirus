import { z } from 'zod'
import { SirusError } from '@sirus/contracts'
import type { HostLimiter } from './host-limiter.js'
import { fetchJson } from './http-json.js'
import { isHttpUrl } from './url.js'
import type { FetchFn, SearchProvider, SearchResult } from './types.js'

/**
 * DuckDuckGo's Instant Answer API (`api.duckduckgo.com/?format=json`), an answer box and related
 * topics rather than ranked links. It is a documented JSON endpoint, not the `/html` page that
 * robots.txt closes. A 202 with an empty body is its soft rate limit; that fails and falls through.
 */
const HOST = 'api.duckduckgo.com'
const TIMEOUT_MS = 8000

const Topic = z.object({ FirstURL: z.string().optional(), Text: z.string().optional() })
const InstantSchema = z.object({
  Heading: z.string().optional(),
  AbstractText: z.string().optional(),
  AbstractURL: z.string().optional(),
  RelatedTopics: z
    .array(z.union([z.object({ Topics: z.array(Topic) }), Topic]))
    .optional()
    .default([]),
})

export interface DdgInstantOptions {
  readonly fetch: FetchFn
  readonly userAgent: string
  readonly limiter: HostLimiter
}

type Parsed = z.infer<typeof InstantSchema>

function flattenTopics(topics: Parsed['RelatedTopics']): readonly z.infer<typeof Topic>[] {
  return topics.flatMap((entry) => ('Topics' in entry ? entry.Topics : [entry]))
}

function toResults(body: Parsed): readonly SearchResult[] {
  const rows: SearchResult[] = []
  if (
    body.AbstractText !== undefined &&
    body.AbstractText !== '' &&
    isHttpUrl(body.AbstractURL ?? '')
  ) {
    rows.push({
      title:
        body.Heading === undefined || body.Heading === '' ? (body.AbstractURL ?? '') : body.Heading,
      url: body.AbstractURL ?? '',
      snippet: body.AbstractText,
      engine: 'ddg-instant',
      referenceOnly: true,
    })
  }
  for (const topic of flattenTopics(body.RelatedTopics)) {
    const url = topic.FirstURL ?? ''
    const text = topic.Text ?? ''
    if (!isHttpUrl(url) || text === '') continue
    rows.push({
      title: text.split(' - ')[0] ?? text,
      url,
      snippet: text,
      engine: 'ddg-instant',
      referenceOnly: true,
    })
  }
  return rows
}

export function createDdgInstantProvider(options: DdgInstantOptions): SearchProvider {
  return {
    id: 'ddg-instant',
    async search(query, { limit, signal }) {
      const url = new URL(`https://${HOST}/`)
      url.searchParams.set('q', query)
      url.searchParams.set('format', 'json')
      url.searchParams.set('no_html', '1')
      url.searchParams.set('skip_disambig', '1')
      const body = await options.limiter.run(
        HOST,
        () =>
          fetchJson({
            fetch: options.fetch,
            url: url.toString(),
            init: { headers: { Accept: 'application/json', 'User-Agent': options.userAgent } },
            timeoutMs: TIMEOUT_MS,
            label: 'DuckDuckGo Instant Answer',
            ...(signal === undefined ? {} : { signal }),
          }),
        signal,
      )
      const parsed = InstantSchema.safeParse(body)
      if (!parsed.success) {
        throw new SirusError('provider_unreachable', 'DuckDuckGo returned an unexpected answer.')
      }
      return toResults(parsed.data).slice(0, limit)
    },
  }
}
