import { realpathSync } from 'node:fs'
import { totalmem } from 'node:os'
import { join } from 'node:path'
import {
  SirusError,
  randomIdGen,
  systemClock,
  type Clock,
  type IdGen,
  type ModelProvider,
  type PolicyGate,
  type RunTurn,
  type ToolDefinition,
} from '@sirus/contracts'
import { runTurn } from '@sirus/loop'
import { createProfileStore, type ProfileStore } from '@sirus/models'
import { createPlatform, type Env, type ExecFn, type OsInfo, type Platform } from '@sirus/platform'
import { createPolicyGate } from '@sirus/policy'
import {
  createOllamaProvider,
  createOpenAICompatibleProvider,
  type FetchLike,
} from '@sirus/provider'
import {
  createCheckpointStore,
  createCodingTools,
  policyHints,
  type CheckpointStore,
} from '@sirus/tools'
import { createJsonlTraceSink, type JsonlTraceSink } from '@sirus/trace'
import {
  createBraveProvider,
  createDdgsProvider,
  createPageReader,
  createSearchChain,
  createSearxngProvider,
  createTavilyProvider,
  createWebTools,
  detectSearxng,
  type PageReader,
  type SearchProvider,
  type WebClock,
} from '@sirus/web'
import { createGetTimeTool } from './chat-tools.js'
import type { SirusCoreConfig } from './config.js'
import type { ToolKit } from './skills.js'

/**
 * What tests and surfaces may replace. Everything is optional: the defaults are the real
 * machine (the system clock, random ids, `node:child_process`, global `fetch`).
 */
export interface SirusCoreDeps {
  readonly clock?: Clock
  readonly idGen?: IdGen
  /** Runs programs without a shell: the clipboard and the keyless search use it. */
  readonly exec?: ExecFn
  readonly fetch?: FetchLike
  /** Use this provider instead of building one from `config.runtime`. */
  readonly provider?: ModelProvider
  readonly runTurn?: RunTurn
  /** The process environment the shell tool and the policy gate see. Default `process.env`. */
  readonly env?: Env
  readonly os?: OsInfo
  readonly totalMemBytes?: number
  readonly realpath?: (path: string) => string
  /** Paces page reads; tests pass one that does not wait. */
  readonly webClock?: WebClock
  /** Offer exactly these tools in every turn, whatever the skill (demos and tests). */
  readonly tools?: readonly ToolDefinition[]
}

export interface DataDirs {
  readonly profiles: string
  readonly traces: string
  readonly sessions: string
  readonly checkpoints: string
}

export interface Assembly {
  readonly clock: Clock
  readonly idGen: IdGen
  readonly provider: ModelProvider
  readonly profiles: ProfileStore
  readonly trace: JsonlTraceSink
  readonly checkpoints: CheckpointStore
  readonly platform: Platform
  readonly policy: PolicyGate
  readonly kit: ToolKit
  readonly reader: PageReader
  readonly dirs: DataDirs
  readonly runTurn: RunTurn
  readonly totalMemBytes: number
}

export function dataDirs(dataDir: string): DataDirs {
  return {
    profiles: join(dataDir, 'profiles'),
    traces: join(dataDir, 'traces'),
    sessions: join(dataDir, 'sessions'),
    checkpoints: join(dataDir, 'checkpoints'),
  }
}

function buildProvider(config: SirusCoreConfig, deps: SirusCoreDeps): ModelProvider {
  if (deps.provider !== undefined) return deps.provider
  const fetch = deps.fetch === undefined ? {} : { fetch: deps.fetch }
  const { kind, baseUrl, apiKey } = config.runtime
  if (kind === 'ollama') return createOllamaProvider({ baseUrl, ...fetch })
  return createOpenAICompatibleProvider({
    baseUrl,
    ...(apiKey === undefined ? {} : { apiKey }),
    ...fetch,
  })
}

type WebFetch = (input: string, init?: RequestInit) => Promise<Response>

/** SearXNG: the configured URL, else whatever answers on the usual local ports (found on first use). */
function lazySearxng(url: string | undefined, fetch: WebFetch): SearchProvider {
  let found: Promise<SearchProvider | undefined> | undefined
  const find = (): Promise<SearchProvider | undefined> =>
    url === undefined
      ? detectSearxng({ fetch })
      : Promise.resolve(createSearxngProvider({ baseUrl: url, fetch }))
  return {
    id: 'searxng',
    async search(query, options) {
      found ??= find()
      const provider = await found
      if (provider === undefined) {
        found = undefined
        throw new SirusError('unsupported', 'No SearXNG is running here.')
      }
      return provider.search(query, options)
    },
  }
}

/** The search order: SearXNG, then keyed APIs the user supplied, then keyless ddgs. */
function searchProviders(
  config: SirusCoreConfig,
  fetch: WebFetch,
  exec: ExecFn,
): readonly SearchProvider[] {
  const { braveApiKey, tavilyApiKey } = config.search
  return [
    lazySearxng(config.searxngUrl, fetch),
    ...(braveApiKey === undefined ? [] : [createBraveProvider({ apiKey: braveApiKey, fetch })]),
    ...(tavilyApiKey === undefined ? [] : [createTavilyProvider({ apiKey: tavilyApiKey, fetch })]),
    ...(config.ddgs ? [createDdgsProvider({ exec })] : []),
  ]
}

function buildPolicy(config: SirusCoreConfig, platform: Platform, deps: SirusCoreDeps) {
  const env: Env = { ...platform.env, HOME: platform.env.HOME ?? platform.os.homeDir }
  const gate = createPolicyGate({
    workspaceRoots: config.workspaceRoots,
    protectedPaths: [platform.appDataDir()],
    env,
    realpath: deps.realpath ?? realpathSync,
    ...(config.rules === undefined ? {} : { rules: config.rules }),
    shellTools: Object.fromEntries(policyHints.shellTools.map((h) => [h.tool, h.argName])),
    fileTools: Object.fromEntries(
      policyHints.fileTools.map((h) => [h.tool, { pathArgs: h.pathArgs, write: h.write }]),
    ),
  })
  const policy: PolicyGate = {
    decide(call, tool, input) {
      const { decision, lines } = gate.assess(call, tool, input)
      return Promise.resolve(lines.length === 0 ? decision : { ...decision, lines })
    },
  }
  return policy
}

/** Build every part a turn needs, once. The data folder is created on first write, not here. */
export function assemble(config: SirusCoreConfig, deps: SirusCoreDeps = {}): Assembly {
  const clock = deps.clock ?? systemClock
  const dirs = dataDirs(config.dataDir)
  const baseEnv = deps.env ?? process.env
  const platform = createPlatform({
    env: { ...baseEnv, SIRUS_HOME: config.dataDir },
    ...(deps.os === undefined ? {} : { os: deps.os }),
    ...(deps.exec === undefined ? {} : { exec: deps.exec }),
  })
  const fetch: WebFetch = deps.fetch ?? ((url, init) => globalThis.fetch(url, init))
  const checkpoints = createCheckpointStore(dirs.checkpoints)
  const coding = createCodingTools({
    platform,
    checkpoints,
    workspaceRoots: config.workspaceRoots,
    clock,
  })
  const reader = createPageReader({
    fetch,
    ...(deps.webClock === undefined ? {} : { clock: deps.webClock }),
  })
  const search = createSearchChain(searchProviders(config, fetch, platform.exec))
  return {
    clock,
    idGen: deps.idGen ?? randomIdGen,
    provider: buildProvider(config, deps),
    profiles: createProfileStore(dirs.profiles),
    trace: createJsonlTraceSink({ dir: dirs.traces, clock }),
    checkpoints,
    platform,
    policy: buildPolicy(config, platform, deps),
    kit: {
      getTime: createGetTimeTool(clock),
      coding,
      web: createWebTools({ search, reader }),
    },
    reader,
    dirs,
    runTurn: deps.runTurn ?? runTurn,
    totalMemBytes: deps.totalMemBytes ?? totalmem(),
  }
}
