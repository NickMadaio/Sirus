import {
  SEARCH_KEY_PROVIDERS,
  SearchKeyProviderSchema,
  type PutSearchKeyBody,
  type SEARCH_KEYS_ROUTES,
  type SearchKeyProvider,
  type SearchKeyStatus,
} from '@sirus/app-api'
import type { SecretStore } from '@sirus/platform'
import { HttpError } from './errors.js'
import type { Handler, RouteInput } from './handlers.js'

type KeysRouteName = keyof typeof SEARCH_KEYS_ROUTES

function providerOf(input: RouteInput): SearchKeyProvider {
  const parsed = SearchKeyProviderSchema.safeParse(input.params.provider)
  if (!parsed.success) throw new HttpError(404, 'not_found', 'No such search provider.')
  return parsed.data
}

async function statusOf(
  secrets: SecretStore,
  provider: SearchKeyProvider,
): Promise<SearchKeyStatus> {
  const stored = await secrets.get(provider).catch(() => undefined)
  return { provider, set: stored !== undefined && stored !== '' }
}

/**
 * The search key routes. Keys go into the keychain and are never read back out through the API:
 * every reply says only whether one is set.
 */
export function createSearchKeysHandlers(secrets: SecretStore): Record<KeysRouteName, Handler> {
  return {
    searchKeys: () => Promise.all(SEARCH_KEY_PROVIDERS.map((name) => statusOf(secrets, name))),
    putSearchKey: async (input) => {
      const provider = providerOf(input)
      await secrets.set(provider, (input.body as PutSearchKeyBody).key)
      return { provider, set: true }
    },
    deleteSearchKey: async (input) => {
      const provider = providerOf(input)
      await secrets.remove(provider)
      return { provider, set: false }
    },
  }
}
