import { z } from 'zod'
import type { Route } from './routes.js'
import { PutSearchKeyBodySchema, SearchKeyStatusSchema } from './search-keys-schemas.js'

/**
 * The user's own search keys, kept in the operating system's keychain (never in a settings file).
 * Where the OS has no keychain support yet, saving answers 501 and the keys come from environment
 * variables instead.
 */
export const SEARCH_KEYS_ROUTES = {
  /** Which providers have a saved key. Never returns a key. */
  searchKeys: {
    method: 'GET',
    path: '/api/search/keys',
    response: z.array(SearchKeyStatusSchema),
  },
  /** Save a key for `brave`, `tavily` or `exa`. 404 for any other provider. */
  putSearchKey: {
    method: 'PUT',
    path: '/api/search/keys/:provider',
    body: PutSearchKeyBodySchema,
    response: SearchKeyStatusSchema,
  },
  /** Forget a saved key. */
  deleteSearchKey: {
    method: 'DELETE',
    path: '/api/search/keys/:provider',
    response: SearchKeyStatusSchema,
  },
} as const satisfies Record<string, Route>
