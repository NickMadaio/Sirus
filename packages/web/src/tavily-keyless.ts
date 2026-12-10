import { SirusError } from '@sirus/contracts'
import { TavilySchema, tavilyResults } from './api-providers.js'
import { memoryCell, type Cell } from './cell.js'
import { fetchJson } from './http-json.js'
import { systemWebClock, type FetchFn, type SearchProvider, type WebClock } from './types.js'

/**
 * Tavily's keyless mode, as documented at https://docs.tavily.com/documentation/keyless (read
 * 2026-12-09): `POST https://api.tavily.com/search` with the header `X-Tavily-Access-Mode: keyless`
 * and no account. The page says only that it is "free but rate-limited"; it gives no numbers and
 * no separate terms. The query is sent to Tavily's cloud. This is on by default (`search.cloudKeyless`
 * defaults to true, the owner's choice so search works at once), so the first-run text and the
 * Settings hint say so plainly, and the user can turn it off or add their own key.
 */
const KEYLESS_URL = 'https://api.tavily.com/search'
const TIMEOUT_MS = 10_000
/** After a rate limit, leave Tavily alone this long instead of asking again for every search. */
export const KEYLESS_COOLDOWN_MS = 5 * 60_000

export interface TavilyKeylessOptions {
  readonly fetch: FetchFn
  readonly clock?: WebClock
  /** When to ask again after a 429. A server shares one across cores and saves it to disk. */
  readonly cooldown?: Cell<number>
}

export function createTavilyKeylessProvider(options: TavilyKeylessOptions): SearchProvider {
  const clock = options.clock ?? systemWebClock
  const cooldown = options.cooldown ?? memoryCell(0)
  // Watch the status so a 429 starts the cooldown; fetchJson itself only reports a message.
  const watched: FetchFn = async (url, init) => {
    const response = await options.fetch(url, init)
    if (response.status === 429) cooldown.set(clock.now() + KEYLESS_COOLDOWN_MS)
    return response
  }
  return {
    id: 'tavily-keyless',
    async search(query, { limit, timeRange, signal }) {
      if (clock.now() < cooldown.get()) {
        throw new SirusError('provider_unreachable', 'Tavily keyless is rate limited; waiting.')
      }
      const body = await fetchJson({
        fetch: watched,
        url: KEYLESS_URL,
        init: {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Tavily-Access-Mode': 'keyless' },
          body: JSON.stringify({
            query,
            max_results: limit,
            ...(timeRange === undefined ? {} : { time_range: timeRange }),
          }),
        },
        timeoutMs: TIMEOUT_MS,
        label: 'Tavily keyless',
        ...(signal === undefined ? {} : { signal }),
      })
      const parsed = TavilySchema.safeParse(body)
      if (!parsed.success) {
        throw new SirusError('provider_unreachable', 'Tavily keyless sent an unexpected answer.')
      }
      return tavilyResults(parsed.data).map((row) => ({ ...row, engine: 'tavily-keyless' }))
    },
  }
}
