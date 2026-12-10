import { SirusError } from '@sirus/contracts'
import { memoryCell, type BrowserLimits, type Cell } from './cell.js'
import { classifyPage } from './classify.js'
import type { SearchEngineAdapter } from './search-adapter.js'
import { systemWebClock, type SearchProvider, type WebClock } from './types.js'

/**
 * SIRUS's own scraper, the last resort: it runs one query on a search engine's results page in a
 * short-lived page of SIRUS's headless browser and reads the titles, links and snippets.
 *
 * Be honest about it: search engines' terms may disallow automated queries. This runs on the
 * user's own machine, at low volume, only when every other source returned nothing, and the user
 * can turn it off (`search.browserFallback`). It is throttled hard, never tries to solve a CAPTCHA
 * or get past a bot check, and stops for a while when it meets one.
 */
export const MIN_INTERVAL_MS = 10_000
export const DAILY_CAP = 40
/** After a bot check, do not ask this engine again for this long. */
export const CHALLENGE_BACKOFF_MS = 6 * 3_600_000
const DAY_MS = 86_400_000

/** The rendered HTML of a URL (the browser's `render`). It throws when the browser cannot. */
export type RenderFn = (url: string, signal?: AbortSignal) => Promise<string>

export interface BrowserSearchOptions {
  readonly adapter: SearchEngineAdapter
  readonly render: RenderFn
  /** True when the browser is switched on and installed. */
  readonly available: () => boolean
  readonly clock?: WebClock
  readonly minIntervalMs?: number
  readonly dailyCap?: number
  /** Where the limits are kept. A server shares one across cores so a rebuild cannot reset them. */
  readonly limits?: Cell<BrowserLimits | undefined>
}

const refuse = (message: string): SirusError => new SirusError('unsupported', message)

function isChallenge(html: string): boolean {
  const fetched = {
    url: '',
    finalUrl: '',
    status: 200,
    contentType: 'text/html',
    kind: 'html',
    body: html,
    truncated: false,
  } as const
  return classifyPage(fetched) === 'challenge'
}

export function createBrowserSearchProvider(options: BrowserSearchOptions): SearchProvider {
  const clock = options.clock ?? systemWebClock
  const interval = options.minIntervalMs ?? MIN_INTERVAL_MS
  const cap = options.dailyCap ?? DAILY_CAP
  const limits = options.limits ?? memoryCell<BrowserLimits | undefined>(undefined)

  function admit(): void {
    if (!options.available())
      throw refuse('SIRUS browser search needs the browser installed and on.')
    const now = clock.now()
    const state = limits.get() ?? { blockedUntil: 0, windowStartedAt: now, count: 0 }
    if (now < state.blockedUntil)
      throw refuse('The search page showed a bot check; not trying again for a while.')
    const fresh =
      now - state.windowStartedAt >= DAY_MS ? { ...state, windowStartedAt: now, count: 0 } : state
    if (fresh.count >= cap) throw refuse('The browser search daily limit is used up.')
    if (fresh.lastStart !== undefined && now - fresh.lastStart < interval) {
      throw refuse('Browser search is limited to one query every 10 seconds.')
    }
    limits.set({ ...fresh, lastStart: now, count: fresh.count + 1 })
  }

  return {
    id: 'browser',
    async search(query, { limit, timeRange, signal }) {
      admit()
      const html = await options.render(options.adapter.searchUrl(query, timeRange), signal)
      const rows = options.adapter.parse(html, limit)
      // A page that gave results is not a challenge, even if its scripts mention one.
      if (rows.length === 0 && isChallenge(html)) {
        const current = limits.get()
        if (current !== undefined) {
          limits.set({ ...current, blockedUntil: clock.now() + CHALLENGE_BACKOFF_MS })
        }
        throw refuse('The search page showed a bot check. SIRUS does not try to get past it.')
      }
      return rows
    },
  }
}
