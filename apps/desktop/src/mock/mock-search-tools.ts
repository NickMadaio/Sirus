import type { SearchToolsClient, SearchToolsInfo } from '@sirus/app-api'

const ARCHIVE_BYTES = 15_000_000
const STEPS = 8
const STEP_MS = 350
export const MOCK_SEARCH_TOOLS_VERSION = '0.13.13'

export interface MockSearchTools {
  readonly client: SearchToolsClient
  /** Listen for status changes (what the `search-tools-status` event carries). */
  onStatus(listener: (info: SearchToolsInfo) => void): () => void
}

/**
 * Local search tools that "download" in a few seconds, for `?mock`: the same `SearchToolsClient`
 * surface as the real core. Nothing is fetched.
 */
export function createMockSearchTools(isEnabled: () => boolean): MockSearchTools {
  let info: Omit<SearchToolsInfo, 'enabled'> = { status: 'missing' }
  let timer: ReturnType<typeof setTimeout> | undefined
  let listeners: readonly ((info: SearchToolsInfo) => void)[] = []

  const current = (): SearchToolsInfo => ({ ...info, enabled: isEnabled() })
  const publish = (next: Omit<SearchToolsInfo, 'enabled'>): SearchToolsInfo => {
    info = next
    const whole = current()
    for (const listener of listeners) listener(whole)
    return whole
  }
  const tick = (step: number): void => {
    if (step >= STEPS) {
      publish({ status: 'ready', version: MOCK_SEARCH_TOOLS_VERSION })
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
