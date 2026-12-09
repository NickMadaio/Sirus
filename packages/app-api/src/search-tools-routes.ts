import type { Route } from './routes.js'
import { SearchToolsInfoSchema } from './search-tools-schemas.js'

/** The local search tools download. Nothing is fetched until `searchToolsInstall` is called. */
export const SEARCH_TOOLS_ROUTES = {
  searchTools: { method: 'GET', path: '/api/search/tools', response: SearchToolsInfoSchema },
  /** Start the download (about 15 MB for uv; ddgs and Python arrive on the first search). Returns at once; progress arrives as `search-tools-status` events. */
  searchToolsInstall: {
    method: 'POST',
    path: '/api/search/tools/install',
    response: SearchToolsInfoSchema,
  },
  /** Stop a download and delete the tools folder (uv, its cache and its Pythons). */
  searchToolsRemove: {
    method: 'POST',
    path: '/api/search/tools/remove',
    response: SearchToolsInfoSchema,
  },
} as const satisfies Record<string, Route>
