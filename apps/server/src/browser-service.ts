import type { BrowserInfo } from '@sirus/app-api'
import { CONSENT_MESSAGE, type BrowserManager, type BrowserState } from '@sirus/browser'
import { HttpError } from './errors.js'
import type { SettingsStore } from './settings-store.js'

/** The download of SIRUS's own browser, behind the routes. The user's setting is the consent. */
export interface BrowserService {
  info(): Promise<BrowserInfo>
  /** Start the download. 409 unless the browser is turned on in settings. */
  install(): Promise<BrowserInfo>
  remove(): Promise<BrowserInfo>
  /** Every change of state, in order, as the app sees it. */
  subscribe(listener: (info: BrowserInfo) => void): () => void
  close(): Promise<void>
}

export interface BrowserServiceOptions {
  readonly settings: SettingsStore
  readonly manager: BrowserManager
}

/** The manager's state plus the setting, in the shape the API sends. */
export function toBrowserInfo(state: BrowserState, enabled: boolean): BrowserInfo {
  return {
    status: state.status,
    enabled,
    ...(state.version === undefined ? {} : { version: state.version }),
    ...(state.progress === undefined ? {} : { progress: state.progress }),
    ...(state.error === undefined ? {} : { error: state.error }),
  }
}

export function createBrowserService(options: BrowserServiceOptions): BrowserService {
  const { manager, settings } = options
  const enabled = async (): Promise<boolean> => (await settings.load()).browser?.enabled === true
  const info = async (): Promise<BrowserInfo> => toBrowserInfo(manager.state(), await enabled())
  return {
    info,
    async install() {
      if (!(await enabled())) throw new HttpError(409, 'browser_disabled', CONSENT_MESSAGE)
      await manager.beginInstall()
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
            listener(toBrowserInfo(state, await enabled()))
          })
          .catch(() => undefined)
      })
    },
    close: () => manager.close(),
  }
}
