import { render, type ComponentChild } from 'preact'
import { createStore, type Store } from '../state/store.js'
import { installTauriBridge } from '../bridge/tauri.js'
import { bridge, coreConfig } from '../ui/bridge.js'
import { withMockPickFolder } from '../mock/mock-bridge.js'
import { watchPaused } from '../ui/pause-motion.js'
import { connectCore } from './connect.js'

/** Shared start-up for the three windows: pick a core, build the store, draw. */
export async function boot(
  draw: (store: Store, params: URLSearchParams, mock: boolean) => ComponentChild,
): Promise<void> {
  const root = document.getElementById('app')
  if (root === null) return
  watchPaused()
  await installTauriBridge()
  const { client, mock } = await connectCore(window.location.search, coreConfig(bridge()))
  if (window.__SIRUS__ !== undefined) document.body.classList.add('in-shell')
  if (mock) window.__SIRUS__ = withMockPickFolder(bridge())
  const store = createStore(client)
  render(draw(store, new URLSearchParams(window.location.search), mock), root)
}
