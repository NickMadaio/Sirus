import type { Route } from './routes.js'
import {
  ComputerPermissionsSchema,
  PermissionRequestBodySchema,
  ScreenAccessSchema,
} from './screen-schemas.js'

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
  /** Accessibility and Screen Recording, as the helper sees them. A check: it never raises a dialog. */
  computerPermissions: {
    method: 'GET',
    path: '/api/computer/permissions',
    response: ComputerPermissionsSchema,
  },
  /**
   * Raise the macOS dialog for one permission, and answer with where both stand afterwards. This is
   * the only route that can prompt; it runs when the user presses Grant.
   */
  computerPermissionRequest: {
    method: 'POST',
    path: '/api/computer/permissions/request',
    body: PermissionRequestBodySchema,
    response: ComputerPermissionsSchema,
  },
} as const satisfies Record<string, Route>
