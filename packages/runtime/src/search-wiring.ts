import { SirusError } from '@sirus/contracts'
import type { BrowserManager } from '@sirus/browser'
import type { ExecFn } from '@sirus/platform'
import { resolveManagedUv } from '@sirus/search-tools'
import {
  createBraveProvider,
  createBrowserSearchProvider,
  createDdgInstantProvider,
  createDdgsProvider,
  createExaProvider,
  createHostLimiter,
  createSearxngProvider,
  createTavilyKeylessProvider,
  createTavilyProvider,
  createWikipediaProvider,
  detectSearxng,
  duckDuckGoWebAdapter,
  sirusUserAgent,
  type SearchProvider,
  type WebClock,
} from '@sirus/web'
import type { SirusCoreConfig } from './config.js'

type WebFetch = (input: string, init?: RequestInit) => Promise<Response>

/** SearXNG: the configured URL, else whatever answers on the usual local ports (found on first use). */
function lazySearxng(url: string | undefined, fetch: WebFetch): SearchProvider {
  let found: Promise<SearchProvider | undefined> | undefined
  const find = (): Promise<SearchProvider | undefined> =>
    url === undefined
      ? detectSearxng({ fetch })
      : Promise.resolve(createSearxngProvider({ baseUrl: url, fetch }))
  return {
    id: 'searxng',
    async search(query, options) {
      found ??= find()
      const provider = await found
      if (provider === undefined) {
        found = undefined
        throw new SirusError('unsupported', 'No SearXNG is running here.')
      }
      return provider.search(query, options)
    },
  }
}

export interface SearchWiringOptions {
  readonly config: SirusCoreConfig
  readonly fetch: WebFetch
  readonly exec: ExecFn
  readonly browser: BrowserManager
  readonly version: string
  readonly clock?: WebClock
}

/** The providers the user's own key or server supplies; they come first and keep this order. */
function userProviders(options: SearchWiringOptions): readonly SearchProvider[] {
  const { config, fetch } = options
  const { braveApiKey, tavilyApiKey, exaApiKey } = config.search
  return [
    lazySearxng(config.searxngUrl, fetch),
    ...(braveApiKey === undefined ? [] : [createBraveProvider({ apiKey: braveApiKey, fetch })]),
    ...(tavilyApiKey === undefined ? [] : [createTavilyProvider({ apiKey: tavilyApiKey, fetch })]),
    ...(exaApiKey === undefined ? [] : [createExaProvider({ apiKey: exaApiKey, fetch })]),
  ]
}

/**
 * The search order, first that answers wins:
 * 1. the user's own: SearXNG, then a Brave, Tavily or Exa key;
 * 2. Tavily keyless (the query goes to Tavily's cloud; `search.cloudKeyless`);
 * 3. ddgs through uv (the local tools, once the user installs them);
 * 4. Wikipedia, then DuckDuckGo's Instant Answer (reference leads only);
 * 5. SIRUS's own scraper through its headless browser, the last resort (`search.browserFallback`).
 */
export function searchProviders(options: SearchWiringOptions): readonly SearchProvider[] {
  const { config, fetch, exec, browser } = options
  const clock = options.clock === undefined ? {} : { clock: options.clock }
  const limiter = createHostLimiter(clock)
  const userAgent = sirusUserAgent(options.version)
  const { tavilyApiKey, cloudKeyless, browserFallback } = config.search
  const keyless = cloudKeyless !== false && tavilyApiKey === undefined
  return [
    ...userProviders(options),
    ...(keyless ? [createTavilyKeylessProvider({ fetch, ...clock })] : []),
    ...(config.ddgs
      ? [createDdgsProvider({ exec, managedUv: () => resolveManagedUv(config.dataDir) })]
      : []),
    createWikipediaProvider({ fetch, userAgent, limiter }),
    createDdgInstantProvider({ fetch, userAgent, limiter }),
    ...(browserFallback !== false && config.browser?.enabled === true
      ? [
          createBrowserSearchProvider({
            adapter: duckDuckGoWebAdapter,
            render: (url, signal) => browser.render(url, signal),
            available: () => browser.status() === 'ready',
            ...clock,
          }),
        ]
      : []),
  ]
}
