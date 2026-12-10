import type { SecretStore } from '@sirus/platform'
import {
  createBraveProvider,
  createExaProvider,
  createTavilyProvider,
  type SearchProvider,
} from '@sirus/web'

type WebFetch = (input: string, init?: RequestInit) => Promise<Response>

/** The providers that take the user's own key; the keychain account is the provider's id. */
export const KEYED_PROVIDERS = ['brave', 'tavily', 'exa'] as const
export type KeyedProvider = (typeof KEYED_PROVIDERS)[number]

export interface KeyedSearchOptions {
  readonly fetch: WebFetch
  /** The OS keychain, read first. */
  readonly secrets?: SecretStore | undefined
  /** Keys from environment variables, the fallback. */
  readonly envKeys: Readonly<Partial<Record<KeyedProvider, string>>>
}

type Make = (options: { apiKey: string; fetch: WebFetch }) => SearchProvider
const MAKERS: Readonly<Record<KeyedProvider, Make>> = {
  brave: createBraveProvider,
  tavily: createTavilyProvider,
  exa: createExaProvider,
}

/** The key now: the keychain first, then the environment. A keychain that fails is a missing key. */
export async function resolveSearchKey(
  provider: KeyedProvider,
  options: Pick<KeyedSearchOptions, 'secrets' | 'envKeys'>,
): Promise<string | undefined> {
  const stored = await options.secrets?.get(provider).catch(() => undefined)
  return stored !== undefined && stored !== '' ? stored : options.envKeys[provider]
}

function keyed(provider: KeyedProvider, options: KeyedSearchOptions): SearchProvider {
  return {
    id: provider,
    async isAvailable() {
      return (await resolveSearchKey(provider, options)) !== undefined
    },
    async search(query, searchOptions) {
      const apiKey = await resolveSearchKey(provider, options)
      const made = MAKERS[provider]({ apiKey: apiKey ?? '', fetch: options.fetch })
      return made.search(query, searchOptions)
    },
  }
}

/**
 * Brave, Tavily and Exa, each reading its key when a search runs, so a key saved in Settings
 * works at once and one removed stops being used. A provider with no key is skipped, not tried.
 * Without a keychain, only providers that have an environment key are in the chain at all.
 */
export function keyedSearchProviders(options: KeyedSearchOptions): readonly SearchProvider[] {
  const wanted = KEYED_PROVIDERS.filter(
    (provider) => options.secrets?.supported === true || options.envKeys[provider] !== undefined,
  )
  return wanted.map((provider) => keyed(provider, options))
}
