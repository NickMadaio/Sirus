import type { SearchToolsInfo } from '@sirus/app-api'
import type { SearchToolsManager, SearchToolsState } from '@sirus/search-tools'
import type { SettingsStore } from './settings-store.js'

/**
 * The download of SIRUS's local search tools, behind the routes. The install route is the
 * consent: nothing downloads any other way, and the `search.ddgs` setting only says whether the
 * tools are used once they are there.
 */
export interface SearchToolsService {
  info(): Promise<SearchToolsInfo>
  install(): Promise<SearchToolsInfo>
  remove(): Promise<SearchToolsInfo>
  /** Every change of state, in order, as the app sees it. */
  subscribe(listener: (info: SearchToolsInfo) => void): () => void
  close(): Promise<void>
}

export interface SearchToolsServiceOptions {
  readonly settings: SettingsStore
  readonly manager: SearchToolsManager
}

export function toSearchToolsInfo(state: SearchToolsState, enabled: boolean): SearchToolsInfo {
  return {
    status: state.status,
    enabled,
    ...(state.version === undefined ? {} : { version: state.version }),
    ...(state.progress === undefined ? {} : { progress: state.progress }),
    ...(state.error === undefined ? {} : { error: state.error }),
  }
}

export function createSearchToolsService(options: SearchToolsServiceOptions): SearchToolsService {
  const { manager, settings } = options
  const enabled = async (): Promise<boolean> => (await settings.load()).search.ddgs
  const info = async (): Promise<SearchToolsInfo> =>
    toSearchToolsInfo(manager.state(), await enabled())
  return {
    info,
    async install() {
      manager.beginInstall()
      return info()
    },
    async remove() {
      await manager.remove()
      return info()
    },
    subscribe(listener) {
      // Each frame reads the setting, so frames are chained to keep them in the order they happened.
      let tail: Promise<void> = Promise.resolve()
      return manager.subscribe((state) => {
        tail = tail
          .then(async () => {
            listener(toSearchToolsInfo(state, await enabled()))
          })
          .catch(() => undefined)
      })
    },
    close: () => manager.close(),
  }
}
