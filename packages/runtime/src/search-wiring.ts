import { SirusError } from '@sirus/contracts'
import type { BrowserManager } from '@sirus/browser'
import type { ExecFn, SecretStore } from '@sirus/platform'
import { resolveManagedUv } from '@sirus/search-tools'
import {
  createBrowserSearchProvider,
  createDdgInstantProvider,
  createDdgsProvider,
  createHostLimiter,
  createSearxngProvider,
  createTavilyKeylessProvider,
  createWikipediaProvider,
  detectSearxng,
  duckDuckGoWebAdapter,
  sirusUserAgent,
  type SearchLimits,
  type SearchProvider,
  type WebClock,
} from '@sirus/web'
import type { SirusCoreConfig } from './config.js'
import { keyedSearchProviders } from './keyed-search.js'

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
  /** The OS keychain, where the user's search keys are kept. */
  readonly secrets?: SecretStore
  /** Scraper and Tavily limits the server keeps across cores (and saves); fresh ones when absent. */
  readonly limits?: SearchLimits
}

/** The providers the user's own key or server supplies; they come first and keep this order. */
function userProviders(options: SearchWiringOptions): readonly SearchProvider[] {
  const { config, fetch, secrets } = options
  const { braveApiKey, tavilyApiKey, exaApiKey } = config.search
  const envKeys = {
    ...(braveApiKey === undefined ? {} : { brave: braveApiKey }),
    ...(tavilyApiKey === undefined ? {} : { tavily: tavilyApiKey }),
    ...(exaApiKey === undefined ? {} : { exa: exaApiKey }),
  }
  return [
    lazySearxng(config.searxngUrl, fetch),
    ...keyedSearchProviders({ fetch, secrets, envKeys }),
  ]
}

/** Keyless Tavily steps aside whenever the user has a Tavily key, saved now or from the environment. */
function keylessTavily(options: SearchWiringOptions, clock: { clock?: WebClock }): SearchProvider {
  const { fetch, secrets, limits } = options
  const base = createTavilyKeylessProvider({
    fetch,
    ...clock,
    ...(limits === undefined ? {} : { cooldown: limits.tavilyCoolUntil }),
  })
  return {
    ...base,
    async isAvailable() {
      const stored = await secrets?.get('tavily').catch(() => undefined)
      return stored === undefined || stored === ''
    },
    search: (query, searchOptions) => base.search(query, searchOptions),
  }
}

/**
 * The search order, first that answers wins:
 * 1. the user's own: SearXNG, then a Brave, Tavily or Exa key;
 * 2. ddgs through SIRUS's own uv (the local tools, once the user installs them);
 * 3. Tavily keyless (the query goes to Tavily's cloud; `search.cloudKeyless`, on by default);
 * 4. SIRUS's own scraper through its headless browser (`search.browserFallback`), so real web
 *    results come before the reference-only sources;
 * 5. Wikipedia, then DuckDuckGo's Instant Answer (reference leads only).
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
    ...(config.ddgs
      ? [createDdgsProvider({ exec, managedUv: () => resolveManagedUv(config.dataDir) })]
      : []),
    ...(keyless ? [keylessTavily(options, clock)] : []),
    ...(browserFallback !== false && config.browser?.enabled === true
      ? [
          createBrowserSearchProvider({
            adapter: duckDuckGoWebAdapter,
            render: (url, signal) => browser.render(url, signal),
            available: () => browser.status() === 'ready',
            ...(options.limits === undefined ? {} : { limits: options.limits.browser }),
            ...clock,
          }),
        ]
      : []),
    createWikipediaProvider({ fetch, userAgent, limiter }),
    createDdgInstantProvider({ fetch, userAgent, limiter }),
  ]
}
