/** Start a real server around a fake core, and talk to it with the real client. Tests only. */
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  createAppClient,
  DEFAULT_SHORTCUT,
  type AppClient,
  type EventSourceCtor,
  type EventSourceLike,
  type Settings,
} from '@sirus/app-api'
import type { SirusCore } from '@sirus/runtime'
import type { SetupDeps, SetupService } from '@sirus/setup'
import { createBrainService, type BrainService } from '../brain-service.js'
import { createBrowserService, type BrowserService } from '../browser-service.js'
import { createBrowserManager, type BrowserManager } from '@sirus/browser'
import { createSearchToolsManager, type SearchToolsManager } from '@sirus/search-tools'
import { createSearchToolsService, type SearchToolsService } from '../search-tools-service.js'
import { createAppServer, type AppServer } from '../server.js'
import { createFileSettingsStore, type SettingsStore } from '../settings-store.js'
import { createFakeSecrets, type FakeSecrets } from './fake-secrets.js'
import { createFakeCore, type FakeCore } from './fake-core.js'
import { createTestSetup } from './setup-fakes.js'

export const DEV_ORIGIN = 'http://localhost:5173'

export const DEFAULT_SETTINGS: Settings = {
  runtime: { kind: 'ollama', baseUrl: 'http://127.0.0.1:11434' },
  orchestrator: false,
  search: { ddgs: true },
  shortcut: DEFAULT_SHORTCUT,
  workspaceRoots: [],
}

export interface TestServer {
  readonly core: FakeCore
  readonly server: AppServer
  readonly base: string
  readonly token: string
  readonly client: AppClient
  readonly settingsPath: string
  readonly store: SettingsStore
  readonly setup: SetupService
  readonly brain: BrainService
  readonly browser: BrowserService
  /** The browser manager behind `browser`, with a fake download. */
  readonly browserManager: BrowserManager
  readonly searchTools: SearchToolsService
  /** The manager behind `searchTools`, with a fake download. */
  readonly searchToolsManager: SearchToolsManager
  /** An in-memory stand-in for the keychain; nothing real is touched. */
  readonly secrets: FakeSecrets
  /** A request with the right token unless `headers` replaces it. */
  request(path: string, init?: RequestInit): Promise<Response>
  stop(): Promise<void>
}

export interface TestServerOptions {
  readonly heartbeatMs?: number
  readonly validate?: (settings: Settings) => void
  readonly onSaved?: (settings: Settings) => void
  /** Replace parts of what first-run setup uses. */
  readonly setup?: Partial<SetupDeps>
  /** What the fake Chrome for Testing serves. */
  readonly browserFetch?: (url: string) => Promise<Response>
  /** What the fake GitHub release serves. */
  readonly searchToolsFetch?: (url: string) => Promise<Response>
  /** False to act like a system with no keychain support. */
  readonly secretsSupported?: boolean
  /** Serve this core (a real one around a fake Ollama) in place of the fake core. */
  readonly serve?: SirusCore
}

/** `EventSource` over `fetch`, enough for the client's stream (Node has none). */
export function fetchEventSource(): EventSourceCtor & { readonly opened: () => number } {
  let opened = 0
  class Source implements EventSourceLike {
    onopen: ((event: unknown) => void) | null = null
    onerror: ((event: unknown) => void) | null = null
    private readonly handlers = new Map<string, ((event: { data: string }) => void)[]>()
    private readonly controller = new AbortController()

    constructor(url: string) {
      void this.run(url)
    }

    addEventListener(type: string, listener: (event: { data: string }) => void): void {
      this.handlers.set(type, [...(this.handlers.get(type) ?? []), listener])
    }

    close(): void {
      this.controller.abort()
    }

    private async run(url: string): Promise<void> {
      try {
        const response = await fetch(url, { signal: this.controller.signal })
        if (!response.ok || response.body === null)
          throw new Error(`status ${String(response.status)}`)
        opened += 1
        this.onopen?.({})
        await this.read(response.body)
      } catch {
        if (!this.controller.signal.aborted) this.onerror?.({})
      }
    }

    private async read(body: ReadableStream<Uint8Array>): Promise<void> {
      const decoder = new TextDecoder()
      let buffer = ''
      for await (const chunk of body) {
        buffer += decoder.decode(chunk, { stream: true })
        const frames = buffer.split('\n\n')
        buffer = frames.pop() ?? ''
        for (const frame of frames) this.dispatch(frame)
      }
    }

    private dispatch(frame: string): void {
      const lines = frame.split('\n')
      const type = lines.find((line) => line.startsWith('event: '))?.slice(7)
      const data = lines.find((line) => line.startsWith('data: '))?.slice(6)
      if (type === undefined || data === undefined) return
      for (const handler of this.handlers.get(type) ?? []) handler({ data })
    }
  }
  return Object.assign(Source, { opened: () => opened })
}

export async function startTestServer(options: TestServerOptions = {}): Promise<TestServer> {
  const dir = await mkdtemp(join(tmpdir(), 'sirus-server-'))
  const settingsPath = join(dir, 'settings.json')
  const core = createFakeCore()
  const store = createFileSettingsStore({
    path: settingsPath,
    defaults: DEFAULT_SETTINGS,
    ...(options.validate === undefined ? {} : { validate: options.validate }),
    ...(options.onSaved === undefined ? {} : { onSaved: options.onSaved }),
  })
  const { setup } = await createTestSetup(store, options.setup)
  const brain = createBrainService({ settings: store, dataDir: join(dir, 'data') })
  const browserManager = createBrowserManager({
    dataDir: join(dir, 'data'),
    platform: 'darwin',
    arch: 'arm64',
    fetch: options.browserFetch ?? (() => Promise.resolve(new Response('', { status: 503 }))),
    now: () => Date.now(),
    consent: async () => (await store.load()).browser?.enabled === true,
    vetHost: () => Promise.resolve(undefined),
  })
  const browser = createBrowserService({ settings: store, manager: browserManager })
  const searchToolsManager = createSearchToolsManager({
    dataDir: join(dir, 'data'),
    platform: 'darwin',
    arch: 'arm64',
    fetch: options.searchToolsFetch ?? (() => Promise.resolve(new Response('', { status: 503 }))),
    now: () => Date.now(),
    unzip: () => Promise.resolve(undefined),
  })
  const searchTools = createSearchToolsService({ settings: store, manager: searchToolsManager })
  const secrets = createFakeSecrets(options.secretsSupported !== false)
  const server = createAppServer({
    core: options.serve ?? core,
    settingsStore: store,
    setup,
    brain,
    browser,
    searchTools,
    secrets,
    version: '1.2.3',
    allowedOrigins: ['tauri://localhost', 'http://tauri.localhost', DEV_ORIGIN],
    ...(options.heartbeatMs === undefined ? {} : { heartbeatMs: options.heartbeatMs }),
  })
  const { port, token } = await server.listen(0)
  const base = `http://127.0.0.1:${String(port)}`
  const client = createAppClient({ baseUrl: base, token, EventSourceImpl: fetchEventSource() })
  return {
    core,
    server,
    base,
    token,
    client,
    settingsPath,
    store,
    setup,
    brain,
    browser,
    browserManager,
    searchTools,
    searchToolsManager,
    secrets,
    request: (path, init = {}) =>
      fetch(`${base}${path}`, {
        ...init,
        headers: { Authorization: `Bearer ${token}`, ...(init.headers as Record<string, string>) },
      }),
    stop: async () => {
      await server.close()
      brain.close()
      await browser.close()
      await searchTools.close()
      await rm(dir, { recursive: true, force: true })
    },
  }
}

export const tick = (ms = 20): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

/** Poll until `check` holds (a turn's events arrive on a later tick). */
export async function until(check: () => boolean, limitMs = 2000): Promise<void> {
  const end = Date.now() + limitMs
  while (!check()) {
    if (Date.now() > end) throw new Error('timed out waiting for the condition')
    await tick(5)
  }
}
