import { AppApiError, type BrowserClient, type BrowserInfo } from '@sirus/app-api'

const ARCHIVE_BYTES = 112_000_000
const STEPS = 10
const STEP_MS = 400
export const MOCK_BROWSER_VERSION = '131.0.6778.85'

export interface MockBrowser {
  readonly client: BrowserClient
  /** Listen for status changes (what the `browser-status` event carries). */
  onStatus(listener: (info: BrowserInfo) => void): () => void
}

/**
 * A browser that "downloads" in a few seconds, for `?mock`: the same `BrowserClient` surface
 * as the real core, and the same refusal while the setting is off. Nothing is fetched.
 */
export function createMockBrowser(isEnabled: () => boolean): MockBrowser {
  let info: Omit<BrowserInfo, 'enabled'> = { status: 'missing' }
  let timer: ReturnType<typeof setTimeout> | undefined
  let listeners: readonly ((info: BrowserInfo) => void)[] = []

  const current = (): BrowserInfo => ({ ...info, enabled: isEnabled() })
  const publish = (next: Omit<BrowserInfo, 'enabled'>): BrowserInfo => {
    info = next
    const whole = current()
    for (const listener of listeners) listener(whole)
    return whole
  }
  const tick = (step: number): void => {
    if (step >= STEPS) {
      publish({ status: 'ready', version: MOCK_BROWSER_VERSION })
      return
    }
    publish({
      status: 'downloading',
      progress: {
        phase: 'download',
        receivedBytes: Math.round((ARCHIVE_BYTES * step) / STEPS),
        totalBytes: ARCHIVE_BYTES,
      },
    })
    timer = setTimeout(() => {
      tick(step + 1)
    }, STEP_MS)
  }

  return {
    client: {
      info: () => Promise.resolve(current()),
      install() {
        if (!isEnabled()) {
          return Promise.reject(
            new AppApiError(
              'browser_disabled',
              'Turn on the browser in Settings › Web first.',
              409,
            ),
          )
        }
        if (info.status === 'missing' || info.status === 'error') tick(0)
        return Promise.resolve(current())
      },
      remove() {
        clearTimeout(timer)
        return Promise.resolve(publish({ status: 'missing' }))
      },
    },
    onStatus(listener) {
      listeners = [...listeners, listener]
      return () => {
        listeners = listeners.filter((entry) => entry !== listener)
      }
    },
  }
}
