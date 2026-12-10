/** Test doubles for the CLI. For tests only; never imported by product code. */
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  SirusError,
  createFixedClock,
  createSequentialIdGen,
  type ChatRequest,
  type LoadRequest,
  type LoadedModel,
  type ModelDetails,
  type ModelInfo,
  type ModelProvider,
  type ProviderChunk,
} from '@sirus/contracts'
import { runTurn } from '@sirus/loop'
import { createDemoRegistry } from '../demo-tools.js'
import { createLineQueue, type LineReader } from '../line-queue.js'
import type { CliEnv } from '../env.js'
import type { CliIo } from '../io.js'

export interface Captured {
  readonly io: CliIo
  readonly out: () => string
  readonly err: () => string
}

export function captureIo(): Captured {
  const out: string[] = []
  const err: string[] = []
  return {
    io: { stdout: (text) => out.push(text), stderr: (text) => err.push(text) },
    out: () => out.join(''),
    err: () => err.join(''),
  }
}

const STATS = {
  loadDurationMs: 0,
  promptTokens: 10,
  evalTokens: 5,
  totalDurationMs: 1,
  doneReason: 'stop',
} as const

export const say = (text: string): readonly ProviderChunk[] => [
  { type: 'content', delta: text },
  { type: 'done', stats: STATS },
]

export const callTool = (
  id: string,
  name: string,
  args: Record<string, unknown>,
): readonly ProviderChunk[] => [
  { type: 'toolCalls', calls: [{ id, name, arguments: args }] },
  { type: 'done', stats: STATS },
]

export const callTools = (
  calls: readonly { id: string; name: string; arguments: Record<string, unknown> }[],
): readonly ProviderChunk[] => [
  { type: 'toolCalls', calls },
  { type: 'done', stats: STATS },
]

export const hang: unique symbol = Symbol('hang')

export type Reply = readonly ProviderChunk[] | typeof hang

export const DIGEST = 'sha256-abc123'

export function modelInfo(name: string, patch: Partial<ModelInfo> = {}): ModelInfo {
  return {
    name,
    digest: DIGEST,
    sizeBytes: 2_500_000_000,
    family: 'qwen',
    parameterSize: '4B',
    quantization: 'Q4_K_M',
    ...patch,
  }
}

/** Where the fake clock starts; fake runtimes set expiries relative to it. */
const FIXED_START = Date.parse('2026-12-09T10:00:00.000Z')

export function loadedModel(name: string, contextLength: number): LoadedModel {
  return {
    name,
    digest: DIGEST,
    sizeBytes: 3_000_000_000,
    vramBytes: 3_000_000_000,
    contextLength,
    expiresAt: '2026-12-09T12:00:00.000Z',
  }
}

export function details(name: string, patch: Partial<ModelDetails> = {}): ModelDetails {
  return {
    name,
    families: ['qwen'],
    parameterSize: '4B',
    quantization: 'Q4_K_M',
    capabilities: { tools: true, vision: false, thinking: true, embedding: false },
    maxContext: 262_144,
    ...patch,
  }
}

export interface FakeProviderOptions {
  readonly models?: readonly ModelInfo[]
  readonly loaded?: readonly LoadedModel[]
  readonly script?: readonly Reply[]
  readonly kind?: ModelProvider['kind']
  readonly unreachable?: boolean
  /** A chat call leaves its model loaded, the way a real runtime does after a cold load. */
  readonly loadOnChat?: boolean
  /** Offer `loadModel`, which makes the model resident, the way an Ollama runtime does. */
  readonly loadable?: boolean
  /** Leave `unloadModel` out, like a runtime that keeps nothing resident. */
  readonly noUnload?: boolean
  /** Make `unloadModel` fail with this message. */
  readonly unloadFails?: string
}

export interface FakeProvider extends ModelProvider {
  requests(): readonly ChatRequest[]
  /** The models `unloadModel` was asked to drop, in order. */
  unloaded(): readonly string[]
}

function unreachable(): SirusError {
  return new SirusError('provider_unreachable', 'connection refused')
}

function waitForAbort(signal: AbortSignal): Promise<never> {
  return new Promise((_resolve, reject) => {
    signal.addEventListener(
      'abort',
      () => {
        reject(new SirusError('cancelled', 'Cancelled'))
      },
      { once: true },
    )
  })
}

export function createFakeProvider(options: FakeProviderOptions = {}): FakeProvider {
  const models = options.models ?? []
  let seen: readonly ChatRequest[] = []
  let loaded: readonly LoadedModel[] = options.loaded ?? []
  let dropped: readonly string[] = []
  async function* chat(request: ChatRequest, signal: AbortSignal): AsyncGenerator<ProviderChunk> {
    const reply = (options.script ?? [])[seen.length]
    seen = [...seen, request]
    if (options.loadOnChat === true && !loaded.some((m) => m.name === request.model)) {
      const keep = request.keepAlive ?? 300
      const expiresAt = new Date(FIXED_START + 2000 + (keep < 0 ? 9e9 : keep * 1000)).toISOString()
      loaded = [...loaded, { ...loadedModel(request.model, request.numCtx), expiresAt }]
    }
    if (reply === undefined) throw new SirusError('internal', 'script ran out of replies')
    if (reply === hang) {
      await waitForAbort(signal)
      return
    }
    yield* reply
  }
  const guarded = <T>(value: T): Promise<T> =>
    options.unreachable === true ? Promise.reject(unreachable()) : Promise.resolve(value)
  return {
    id: 'fake',
    kind: options.kind ?? 'ollama',
    chat,
    requests: () => seen,
    listModels: () => guarded(models),
    loadedModels: () => guarded(loaded),
    showModel: (name) => guarded(details(name)),
    unloaded: () => dropped,
    ...(options.loadable === true
      ? {
          loadModel: (request: LoadRequest) => {
            loaded = [...loaded, loadedModel(request.model, request.numCtx)]
            return Promise.resolve()
          },
        }
      : {}),
    ...(options.noUnload === true
      ? {}
      : {
          unloadModel: (name: string) => {
            if (options.unloadFails !== undefined) {
              return Promise.reject(new SirusError('internal', options.unloadFails))
            }
            dropped = [...dropped, name]
            loaded = loaded.filter((model) => model.name !== name)
            return Promise.resolve()
          },
        }),
  }
}

export function scriptedLines(lines: readonly string[]): LineReader {
  const queue = createLineQueue()
  for (const line of lines) queue.push(line)
  queue.end()
  return queue
}

export interface ManualInterrupts {
  readonly subscribe: (handler: () => void) => () => void
  /** Fire Ctrl+C at every subscriber. */
  readonly fire: () => void
}

export function createManualInterrupts(): ManualInterrupts {
  let handlers: readonly (() => void)[] = []
  return {
    subscribe: (handler) => {
      handlers = [...handlers, handler]
      return () => {
        handlers = handlers.filter((entry) => entry !== handler)
      }
    },
    fire: () => {
      for (const handler of handlers) handler()
    },
  }
}

export function tempHome(): string {
  return mkdtempSync(join(tmpdir(), 'sirus-cli-'))
}

export interface FakeEnvOptions {
  readonly provider?: ModelProvider
  readonly lines?: LineReader
  readonly vars?: Readonly<Record<string, string | undefined>>
  readonly interrupts?: ManualInterrupts
  readonly probe?: CliEnv['probe']
  readonly totalMemBytes?: number
  readonly freeMemBytes?: number
  readonly fetch?: CliEnv['fetch']
  readonly isTty?: boolean
  readonly createTools?: CliEnv['createTools']
  readonly platform?: CliEnv['platform']
  readonly setup?: CliEnv['setup']
}

const GIB = 1024 ** 3

/** An env whose SIRUS_HOME is a fresh temp directory and whose provider is a fake. */
export function createFakeEnv(options: FakeEnvOptions = {}): CliEnv {
  const provider = options.provider ?? createFakeProvider()
  return {
    vars: { SIRUS_HOME: tempHome(), ...options.vars },
    platform: options.platform ?? 'linux',
    homeDir: '/nowhere',
    cwd: '/work',
    isTty: options.isTty ?? false,
    totalMemBytes: options.totalMemBytes ?? 32 * GIB,
    freeMemBytes: () => options.freeMemBytes ?? 24 * GIB,
    fetch: options.fetch ?? (() => Promise.reject(new Error('no network in tests'))),
    clock: createFixedClock(FIXED_START, 10),
    idGen: createSequentialIdGen(),
    lines: options.lines ?? scriptedLines([]),
    interrupts: options.interrupts ?? createManualInterrupts(),
    createProvider: () => provider,
    probe: options.probe ?? (() => Promise.reject(new Error('probe not stubbed'))),
    runTurn,
    createTools: options.createTools ?? createDemoRegistry,
    exec: () => Promise.reject(new Error('no programs in tests')),
    ...(options.setup === undefined ? {} : { setup: options.setup }),
  }
}
