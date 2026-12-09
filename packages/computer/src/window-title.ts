import { resolveFrontmost } from './app-access.js'
import { denyReason, type DenyList } from './deny-list.js'
import type { HelperClient } from './helper-client.js'

/** The app the OS says is in front: just enough to check the deny list and find its window. */
export interface TitledApp {
  readonly name: string
  readonly bundleId: string | undefined
}

/**
 * A reader of the front window's title for `front_app`. It answers only for an app that is not on
 * the deny list (checked before and after the title is known, so a private browser window is
 * refused), and only if the helper agrees which app is in front. Any doubt gives `undefined`.
 */
export function createWindowTitleReader(
  helper: HelperClient,
  denyList: DenyList,
): (app: TitledApp) => Promise<string | undefined> {
  return async (app) => {
    if (app.bundleId === undefined) return undefined
    if (denyReason({ bundleId: app.bundleId, name: app.name }, denyList) !== undefined) {
      return undefined
    }
    const front = await resolveFrontmost({ helper })
    if (front.bundleId.toLowerCase() !== app.bundleId.toLowerCase()) return undefined
    if (denyReason(front, denyList) !== undefined) return undefined
    return front.windowTitle
  }
}
