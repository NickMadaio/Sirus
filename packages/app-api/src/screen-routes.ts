import type { Route } from './routes.js'
import { ScreenAccessSchema } from './screen-schemas.js'

export const SCREEN_ROUTES = {
  /** Whether Screen Recording is allowed for the helper. Asks the helper; never raises a dialog. */
  screenAccess: { method: 'GET', path: '/api/computer/screen', response: ScreenAccessSchema },
} as const satisfies Record<string, Route>
