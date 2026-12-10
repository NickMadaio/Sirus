import type { Route } from './routes.js'
import { ScreenAccessSchema } from './screen-schemas.js'

export const SCREEN_ROUTES = {
  /** Whether Screen Recording is allowed for the helper. Asks the helper; never raises a dialog. */
  screenAccess: { method: 'GET', path: '/api/computer/screen', response: ScreenAccessSchema },
  /**
   * Ask macOS to show its Screen Recording prompt. The desktop calls it once, when the user turns
   * screen viewing on; the passive status check above never does.
   */
  screenAccessRequest: {
    method: 'POST',
    path: '/api/computer/screen/request',
    response: ScreenAccessSchema,
  },
} as const satisfies Record<string, Route>
