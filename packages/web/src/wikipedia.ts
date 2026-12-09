import { z } from 'zod'
import { SirusError } from '@sirus/contracts'
import type { HostLimiter } from './host-limiter.js'
import { fetchJson } from './http-json.js'
import type { FetchFn, SearchProvider, SearchResult } from './types.js'

/**
 * Wikipedia's search API (keyless, CC BY-SA). Wikimedia's access policy
 * (https://www.mediawiki.org/wiki/Wikimedia_APIs/Access_policy) wants a User-Agent that names the
 * client; unidentified clients get the lowest rate tier. Results are reference leads, not a web search.
 */
const HOST = 'en.wikipedia.org'
const TIMEOUT_MS = 10_000

const WikipediaSchema = z.object({
  query: z
    .object({
      search: z.array(z.object({ title: z.string(), snippet: z.string().optional() })),
    })
    .optional(),
})

export interface WikipediaOptions {
  readonly fetch: FetchFn
  readonly userAgent: string
  readonly limiter: HostLimiter
}

/** The snippet comes back with `<span class="searchmatch">` markup and entities; keep the text. */
export function plainSnippet(html: string): string {
  return html
    .replace(/<[^>]*>/g, '')
    .replaceAll('&quot;', '"')
    .replaceAll('&#039;', "'")
    .replaceAll('&amp;', '&')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replace(/\s+/g, ' ')
    .trim()
}

export function createWikipediaProvider(options: WikipediaOptions): SearchProvider {
  return {
    id: 'wikipedia',
    async search(query, { limit, signal }) {
      const url = new URL(`https://${HOST}/w/api.php`)
      url.searchParams.set('action', 'query')
      url.searchParams.set('list', 'search')
      url.searchParams.set('srsearch', query)
      url.searchParams.set('srlimit', String(limit))
      url.searchParams.set('format', 'json')
      url.searchParams.set('utf8', '1')
      const body = await options.limiter.run(
        HOST,
        () =>
          fetchJson({
            fetch: options.fetch,
            url: url.toString(),
            init: { headers: { Accept: 'application/json', 'User-Agent': options.userAgent } },
            timeoutMs: TIMEOUT_MS,
            label: 'Wikipedia',
            ...(signal === undefined ? {} : { signal }),
          }),
        signal,
      )
      const parsed = WikipediaSchema.safeParse(body)
      if (!parsed.success) {
        throw new SirusError('provider_unreachable', 'Wikipedia returned an unexpected response.')
      }
      return (parsed.data.query?.search ?? []).map((row): SearchResult => ({
        title: row.title,
        url: `https://${HOST}/wiki/${encodeURIComponent(row.title.replaceAll(' ', '_'))}`,
        snippet: plainSnippet(row.snippet ?? ''),
        engine: 'wikipedia',
        referenceOnly: true,
      }))
    },
  }
}
