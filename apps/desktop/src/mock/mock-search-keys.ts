import { SEARCH_KEY_PROVIDERS, type SearchKeyProvider, type SearchKeysClient } from '@sirus/app-api'

/**
 * Search keys for `?mock`: only whether a key is set is remembered, so the page behaves like the
 * real one (the key itself is dropped at once and never read back).
 */
export function createMockSearchKeys(): SearchKeysClient {
  let saved: ReadonlySet<SearchKeyProvider> = new Set()
  const status = (provider: SearchKeyProvider) => ({ provider, set: saved.has(provider) })
  return {
    list: () => Promise.resolve(SEARCH_KEY_PROVIDERS.map(status)),
    set: (provider) => {
      saved = new Set([...saved, provider])
      return Promise.resolve(status(provider))
    },
    remove: (provider) => {
      saved = new Set([...saved].filter((entry) => entry !== provider))
      return Promise.resolve(status(provider))
    },
  }
}
