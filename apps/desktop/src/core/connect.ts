import { createAppClient, type AppClient } from '@sirus/app-api'
import { createMockCore } from '../mock/mock-core.js'
import type { MockSetupMode } from '../mock/mock-setup.js'

export interface Connection {
  readonly client: AppClient
  readonly mock: boolean
}

interface CoreConfig {
  readonly baseUrl: string
  readonly token: string
}

function isConfig(value: unknown): value is CoreConfig {
  if (typeof value !== 'object' || value === null) return false
  const record = value as Record<string, unknown>
  return typeof record.baseUrl === 'string' && typeof record.token === 'string'
}

async function devConfig(fetchImpl: typeof fetch): Promise<CoreConfig | null> {
  try {
    const response = await fetchImpl('/__sirus/config.json')
    const body: unknown = await response.json()
    return isConfig(body) ? body : null
  } catch {
    return null
  }
}

function mockSpeed(search: URLSearchParams): number {
  const value = Number(search.get('speed') ?? '1')
  return Number.isFinite(value) && value > 0 ? value : 1
}

/** `?firstrun=1` shows the setup flow in the mock; `norun` and `nomodels` show its empty states. */
function mockSetup(search: URLSearchParams): MockSetupMode {
  const value = search.get('firstrun')
  if (value === null) return 'done'
  if (value === 'norun') return 'no-runtime'
  return value === 'nomodels' ? 'no-models' : 'fresh'
}

/**
 * Pick the core to talk to: `?mock=1` forces the in-memory mock; otherwise the
 * shell's injected config (Tauri), then the dev server's proxy config; with
 * neither, fall back to the mock so the UI can still be demoed.
 */
export async function connectCore(
  search: string,
  injected: CoreConfig | undefined,
  fetchImpl: typeof fetch = globalThis.fetch.bind(globalThis),
): Promise<Connection> {
  const params = new URLSearchParams(search)
  const mock = (): Connection => ({
    client: createMockCore({ speed: mockSpeed(params), setup: mockSetup(params) }),
    mock: true,
  })
  if (params.get('mock') === '1') return mock()
  const config = injected ?? (await devConfig(fetchImpl))
  if (config === null) return mock()
  return { client: createAppClient(config), mock: false }
}
