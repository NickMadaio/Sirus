import type { SirusBridge } from '../ui/bridge.js'

/** The folder the browser mock "picks", so the folder button can be seen without a shell. */
export const MOCK_PICKED_FOLDER = '/Users/you/Documents/Notes'

/** The bridge with a sample `pickFolder`, unless it already has a real one. */
export function withMockPickFolder(hooks: SirusBridge): SirusBridge {
  if (hooks.pickFolder !== undefined) return hooks
  return { ...hooks, pickFolder: () => Promise.resolve(MOCK_PICKED_FOLDER) }
}
