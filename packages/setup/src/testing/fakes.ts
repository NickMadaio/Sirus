/** Fakes for setup tests: no network, no real runtime, no real keychain. Tests only. */
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DEFAULT_SHORTCUT, type Settings } from '@sirus/app-api'
import {
  SirusError,
  createFixedClock,
  type LoadedModel,
  type ModelDetails,
  type ModelInfo,
  type ModelProvider,
} from '@sirus/contracts'
import type { FetchLike } from '@sirus/provider'
import type { SettingsPort, SetupDeps } from '../types.js'

export const GIB = 1024 ** 3
/** One digest per model name, because a profile is saved under its model's digest. */
export const digestOf = (name: string): string => `sha256-${name}`

export const baseSettings: Settings = {
  runtime: { kind: 'ollama', baseUrl: 'http://127.0.0.1:11434' },
  orchestrator: false,
  search: { ddgs: true },
  shortcut: DEFAULT_SHORTCUT,
  workspaceRoots: [],
}

/** The string `'down'` fails like a closed port; a number is a status code; anything else is a JSON body. */
export type Reply = unknown

export interface RoutedFetch extends FetchLike {
  readonly calls: () => readonly string[]
}

/** A fetch that answers by exact URL. Anything not listed is "connection refused". */
export function routedFetch(routes: Readonly<Record<string, Reply>>): RoutedFetch {
  let calls: readonly string[] = []
  const fetch: FetchLike = (url) => {
    calls = [...calls, url]
    const reply = routes[url]
    if (reply === undefined || reply === 'down') return Promise.reject(new Error('refused'))
    if (typeof reply === 'number') return Promise.resolve(new Response('{}', { status: reply }))
    return Promise.resolve(Response.json(reply))
  }
  return Object.assign(fetch, { calls: () => calls })
}

export function modelInfo(name: string, patch: Partial<ModelInfo> = {}): ModelInfo {
  return {
    name,
    digest: digestOf(name),
    sizeBytes: 2_500_000_000,
    family: 'llama',
    parameterSize: '3B',
    quantization: 'Q4_K_M',
    ...patch,
  }
}

export function loadedModel(name: string, contextLength = 16384): LoadedModel {
  return {
    name,
    digest: digestOf(name),
    sizeBytes: 3_000_000_000,
    vramBytes: 3_000_000_000,
    contextLength,
    expiresAt: '2026-12-09T12:00:00.000Z',
  }
}

export interface FakeProviderOptions {
  readonly models?: readonly ModelInfo[]
  readonly loaded?: readonly LoadedModel[]
  readonly embedding?: readonly string[]
  readonly unreachable?: boolean
  readonly kind?: ModelProvider['kind']
}

export function fakeProvider(options: FakeProviderOptions = {}): ModelProvider {
  const down = (): Promise<never> => Promise.reject(new SirusError('provider_unreachable', 'down'))
  const guarded = <T>(value: T): Promise<T> =>
    options.unreachable === true ? down() : Promise.resolve(value)
  return {
    id: 'fake',
    kind: options.kind ?? 'ollama',
    chat: () => {
      throw new SirusError('internal', 'setup tests never chat')
    },
    listModels: () => guarded(options.models ?? []),
    loadedModels: () => guarded(options.loaded ?? []),
    showModel: (name): Promise<ModelDetails> =>
      guarded({
        name,
        families: ['llama'],
        parameterSize: '3B',
        quantization: 'Q4_K_M',
        capabilities: {
          tools: true,
          vision: false,
          thinking: false,
          embedding: options.embedding?.includes(name) === true,
        },
        maxContext: 131_072,
      }),
  }
}

export interface MemorySettings extends SettingsPort {
  readonly current: () => Settings
  readonly saves: () => number
}

export function memorySettings(initial: Settings = baseSettings): MemorySettings {
  let value = initial
  let saves = 0
  return {
    load: () => Promise.resolve(value),
    save: (next) => {
      value = next
      saves += 1
      return Promise.resolve(value)
    },
    current: () => value,
    saves: () => saves,
  }
}

export interface TestDeps extends SetupDeps {
  readonly settings: MemorySettings
}

/** Setup deps over temp folders and fakes. Override what a test cares about. */
export function testDeps(overrides: Partial<SetupDeps> = {}): TestDeps {
  const root = mkdtempSync(join(tmpdir(), 'sirus-setup-'))
  return {
    settings: memorySettings(),
    fetch: routedFetch({}),
    env: {},
    platform: 'linux',
    homeDir: join(root, 'home'),
    dataDir: join(root, 'data'),
    totalMemBytes: 16 * GIB,
    clock: createFixedClock(Date.parse('2026-12-09T10:00:00.000Z'), 10),
    exec: () => Promise.resolve({ code: 1, stdout: '', stderr: '' }),
    probe: () => Promise.reject(new Error('probe not stubbed')),
    createProvider: () => fakeProvider(),
    ...overrides,
  } as TestDeps
}
