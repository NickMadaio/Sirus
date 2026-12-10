import type { Route } from './routes.js'
import { BrowserInfoSchema } from './browser-schemas.js'

/** The browser download. Nothing is fetched until `browserInstall` is called with the setting on. */
export const BROWSER_ROUTES = {
  browser: { method: 'GET', path: '/api/browser', response: BrowserInfoSchema },
  /** Start the download. 409 unless Settings › Web has the browser turned on. Returns at once; progress arrives as `browser-status` events. */
  browserInstall: { method: 'POST', path: '/api/browser/install', response: BrowserInfoSchema },
  /** Stop a download and delete SIRUS's browser folder (the profile too). */
  browserRemove: { method: 'POST', path: '/api/browser/remove', response: BrowserInfoSchema },
} as const satisfies Record<string, Route>
