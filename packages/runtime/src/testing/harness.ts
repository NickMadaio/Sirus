/** A fully faked core for tests: scripted model, temp folders, fake exec and fetch. Tests only. */
import { mkdirSync, mkdtempSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  SirusError,
  createFixedClock,
  createSequentialIdGen,
  type ChatRequest,
  type LoadedModel,
  type ModelInfo,
  type ModelProvider,
  type ProviderChunk,
  type TurnEvent,
} from '@sirus/contracts'
import { sampleProfile } from '@sirus/contracts/testing'
import { PROBE_VERSION, createProfileStore } from '@sirus/models'
import type { ExecFn } from '@sirus/platform'
import { createSirusCore, type SirusCore } from '../core.js'
import type { SirusCoreDeps } from '../assemble.js'
import type { SirusCoreConfigInput } from '../config.js'
import { DIGEST, details, loadedModel, modelInfo } from './models.js'

const STATS = {
  loadDurationMs: 0,
  promptTokens: 10,
  evalTokens: 5,
  totalDurationMs: 1,
  doneReason: 'stop',
} as const

export type Reply = readonly ProviderChunk[] | 'hang'

export const say = (text: string): Reply => [
  { type: 'content', delta: text },
  { type: 'done', stats: STATS },
]

export const call = (id: string, name: string, args: Record<string, unknown>): Reply => [
  { type: 'toolCalls', calls: [{ id, name, arguments: args }] },
  { type: 'done', stats: STATS },
]

export interface ScriptedProvider extends ModelProvider {
  requests(): readonly ChatRequest[]
}

export interface ProviderOptions {
  readonly script: readonly Reply[]
  readonly models?: readonly ModelInfo[]
  readonly loaded?: readonly LoadedModel[]
  readonly unreachable?: boolean
  /** What a model was trained for, by name (a model not named has plenty). */
  readonly maxContexts?: Readonly<Record<string, number>>
}

export function scriptedProvider(options: ProviderOptions): ScriptedProvider {
  let seen: readonly ChatRequest[] = []
  async function* chat(request: ChatRequest, signal: AbortSignal): AsyncGenerator<ProviderChunk> {
    const reply = options.script[seen.length]
    seen = [...seen, request]
    if (reply === undefined) throw new SirusError('internal', 'script ran out of replies')
    if (reply === 'hang') {
      await new Promise<void>((resolve) => {
        if (signal.aborted) resolve()
        else
          signal.addEventListener(
            'abort',
            () => {
              resolve()
            },
            { once: true },
          )
      })
      throw new SirusError('cancelled', 'Cancelled')
    }
    yield* reply
  }
  const guard = <T>(value: T): Promise<T> =>
    options.unreachable === true
      ? Promise.reject(new SirusError('provider_unreachable', 'refused'))
      : Promise.resolve(value)
  return {
    id: 'fake',
    kind: 'ollama',
    chat,
    requests: () => seen,
    listModels: () => guard(options.models ?? [modelInfo('m:4b')]),
    loadedModels: () => guard(options.loaded ?? [loadedModel('m:4b', 16384)]),
    showModel: (name) =>
      guard(
        details(
          name,
          options.maxContexts?.[name] === undefined
            ? {}
            : { maxContext: options.maxContexts[name] },
        ),
      ),
  }
}

export interface TestCore {
  readonly core: SirusCore
  readonly provider: ScriptedProvider
  readonly dataDir: string
  readonly workspace: string
  readonly execCalls: readonly (readonly string[])[]
  /** Fake `fetch` calls, in order. */
  readonly fetched: () => readonly string[]
}

export interface TestCoreOptions extends ProviderOptions {
  readonly config?: Partial<SirusCoreConfigInput>
  readonly deps?: SirusCoreDeps
  readonly exec?: ExecFn
  readonly fetch?: (url: string) => Response
  /** Store a native-mode profile for the model so tool calls use `native`. */
  readonly native?: boolean
}

export const tempDir = (label: string): string =>
  realpathSync(mkdtempSync(join(tmpdir(), `sirus-${label}-`)))

export async function createTestCore(options: TestCoreOptions): Promise<TestCore> {
  const dataDir = tempDir('data')
  // General's folder is `<home>/SIRUS/General`, so a chat that names no project works in the same
  // folder the tests call the workspace.
  const home = tempDir('home')
  const workspace = join(home, 'SIRUS', 'General')
  mkdirSync(workspace, { recursive: true })
  mkdirSync(join(dataDir, 'profiles'), { recursive: true })
  if (options.native !== false) {
    await createProfileStore(join(dataDir, 'profiles')).write(
      sampleProfile({ model: 'm:4b', digest: DIGEST, probeVersion: PROBE_VERSION }),
    )
  }
  const provider = scriptedProvider(options)
  let execCalls: readonly (readonly string[])[] = []
  let fetched: readonly string[] = []
  const exec: ExecFn =
    options.exec ?? (() => Promise.resolve({ code: 1, stdout: '', stderr: 'no exec in tests' }))
  const core = createSirusCore(
    {
      runtime: { kind: 'ollama', baseUrl: 'http://127.0.0.1:11434' },
      dataDir,
      workspaceRoots: [workspace],
      ...options.config,
    },
    {
      clock: createFixedClock(Date.parse('2026-12-09T10:00:00.000Z'), 10),
      idGen: createSequentialIdGen(),
      provider,
      exec: (command, args, execOptions) => {
        execCalls = [...execCalls, [command, ...args]]
        return exec(command, args, execOptions)
      },
      fetch: (url) => {
        fetched = [...fetched, url]
        return options.fetch === undefined
          ? Promise.reject(new Error('no network in tests'))
          : Promise.resolve(options.fetch(url))
      },
      env: { HOME: home, PATH: process.env.PATH ?? '/usr/bin:/bin' },
      totalMemBytes: 64 * 1024 ** 3,
      availableMemBytes: () => Promise.resolve(48 * 1024 ** 3),
      webClock: { now: () => 0, sleep: () => Promise.resolve() },
      ...options.deps,
    },
  )
  return {
    core,
    provider,
    dataDir,
    workspace,
    get execCalls() {
      return execCalls
    },
    fetched: () => fetched,
  }
}

export async function collect(events: AsyncIterable<TurnEvent>): Promise<readonly TurnEvent[]> {
  const seen: TurnEvent[] = []
  for await (const event of events) seen.push(event)
  return seen
}

export async function waitFor(check: () => boolean): Promise<void> {
  for (let i = 0; i < 400 && !check(); i += 1) await new Promise((r) => setTimeout(r, 5))
  if (!check()) throw new Error('timed out waiting')
}

export function finalOf(events: readonly TurnEvent[]) {
  const found = events.find((e) => e.type === 'final')
  if (found?.type !== 'final') throw new Error('no final event')
  return found.result
}
