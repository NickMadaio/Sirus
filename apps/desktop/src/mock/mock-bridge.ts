import type { SirusBridge } from '../ui/bridge.js'

/** The folder the browser mock "picks", so the folder button can be seen without a shell. */
export const MOCK_PICKED_FOLDER = '/Users/you/Documents/Notes'

/** The bridge with a sample `pickFolder` and a do-nothing `revealFolder`, unless it has real ones. */
export function withMockPickFolder(hooks: SirusBridge): SirusBridge {
  return {
    ...hooks,
    pickFolder: hooks.pickFolder ?? (() => Promise.resolve(MOCK_PICKED_FOLDER)),
    revealFolder: hooks.revealFolder ?? (() => Promise.resolve()),
  }
}
