import { normalizeAppName, type AppRef } from './deny-list.js'

/** SIRUS's own app and helper: acting in them would only act on SIRUS, never on the user's app. */
const OWN_NAMES: ReadonlySet<string> = new Set(['sirus', 'sirus helper'])
/** Every SIRUS bundle id starts with this, as the Swift helper's OwnApps matches them. */
const OWN_BUNDLE_PREFIX = 'app.sirus.'

export const OWN_APP_MESSAGE =
  "SIRUS cannot open or operate itself. The user's app is the one behind SIRUS: use " +
  'computer_snapshot to see the app that was in front before SIRUS, or open the app the user named.'

/** Whether `app` (a name or a bundle id) is SIRUS itself. */
export function isOwnApp(app: Partial<AppRef> & { readonly name?: string }): boolean {
  const bundle = (app.bundleId ?? '').trim().toLowerCase()
  const name = normalizeAppName(app.name ?? '')
  return bundle.startsWith(OWN_BUNDLE_PREFIX) || OWN_NAMES.has(name) || OWN_NAMES.has(bundle)
}
