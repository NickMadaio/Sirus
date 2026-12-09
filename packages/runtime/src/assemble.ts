import { realpathSync } from 'node:fs'
import { lookup as dnsLookup } from 'node:dns/promises'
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
import type { BrowserManager } from '@sirus/browser'
import { runTurn } from '@sirus/loop'
import { createProfileStore, type Ownership, type ProfileStore } from '@sirus/models'
import {
  createPlatform,
  moduleDirOf,
  type Env,
  type ExecFn,
  type OsInfo,
  type Platform,
} from '@sirus/platform'
import { createPolicyGate, type ProtectedPathSpec } from '@sirus/policy'
import {
  createOllamaProvider,
  createOpenAICompatibleProvider,
  type FetchLike,
} from '@sirus/provider'
import {
  createCheckpointStore,
  createCodingTools,
  createOsAwarenessTools,
  policyHints,
  type CheckpointStore,
} from '@sirus/tools'
import { createJsonlTraceSink, type JsonlTraceSink } from '@sirus/trace'
import { createSocialSearch, createSocialSearchTool, type WebSearchFn } from '@sirus/social'
import {
  createBraveProvider,
  createDdgsProvider,
  createPageReader,
  createPinnedFetch,
  createSearchChain,
  createSearxngProvider,
  createTavilyProvider,
  createWebTools,
  detectSearxng,
  type LookupAll,
  type PageReader,
  type SearchChain,
  type SearchProvider,
  type WebClock,
} from '@sirus/web'
import {
  createUrlProvenance,
  observeSearchResults,
  withUrlProvenance,
  type UrlProvenance,
} from './url-provenance.js'
import { createBrowserKit, type BrowserKit } from './browser-kit.js'
import { createGetTimeTool } from './chat-tools.js'
import { computerAvailability, screenAvailability } from './computer-availability.js'
import { createComputerKit, type ComputerKitOptions } from './computer-kit.js'
import type { SirusCoreConfig } from './config.js'
import { createMemoryKit, type MemoryKit } from './memory-kit.js'
import type { BrainAccess } from './session-memory.js'
import { confineWrites, type ScopeRoots } from './project-scope.js'
import type { ToolKit } from './skills.js'
import { globalSkillsDir } from './user-skills/skill-format.js'
import { createSkillStore, type SkillStore } from './user-skills/skill-store.js'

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
  /**
   * A brain to write to. When a chat is compacted, its session note there gets a log line. Without
   * one, nothing is saved to memory (the chat is still compacted).
   */
  readonly brain?: BrainAccess
  /**
   * Finds the user's brain each time a turn starts, so a brain chosen after the core was built is
   * used at once. It gives the chat's memory tools (`recall`, `remember`, ...); with neither this
   * nor `brain`, those tools are absent.
   */
  readonly brainSource?: () => Promise<BrainAccess | undefined>
  /**
   * Which loaded models SIRUS itself loaded. A server that rebuilds its core keeps one of these
   * alive across rebuilds, so a model is not forgotten when the settings change.
   */
  readonly ownership?: Ownership
  /**
   * A browser the caller keeps alive across cores (the server owns one so a download survives a
   * settings change). Without it the core makes its own and stops it on `close`.
   */
  readonly browser?: BrowserManager
  /** Replace how the computer helper is started and found (tests). Nothing real runs otherwise. */
  readonly computerHelper?: Pick<ComputerKitOptions, 'connect' | 'exists' | 'sleep' | 'trust'>
}

export interface DataDirs {
  readonly profiles: string
  readonly traces: string
  readonly sessions: string
  /** Deleted sessions wait here. */
  readonly trash: string
  readonly checkpoints: string
  /** The project records: `<dataDir>/projects.json`. */
  readonly projects: string
}

/** What depends on the folders a turn may change. */
export interface ScopedTools {
  readonly policy: PolicyGate
  readonly coding: readonly ToolDefinition[]
  /** The read-only awareness tools; `find_files` searches this scope's folder when it is confined. */
  readonly awareness: readonly ToolDefinition[]
}

export interface Assembly {
  readonly clock: Clock
  readonly idGen: IdGen
  readonly provider: ModelProvider
  readonly profiles: ProfileStore
  readonly trace: JsonlTraceSink
  readonly checkpoints: CheckpointStore
  readonly platform: Platform
  /** The gate for the default roots; a turn uses `scoped(...)` for its own project instead. */
  readonly policy: PolicyGate
  readonly kit: ToolKit
  /** The brain's tools, made per turn when a brain exists. */
  readonly memory: MemoryKit
  /** The user's skills (folders with a SKILL.md), scanned on demand. */
  readonly skills: SkillStore
  /** The coding tools and policy gate for one turn's folders (made once per distinct scope). */
  readonly scoped: (scope: ScopeRoots) => ScopedTools
  readonly reader: PageReader
  /** SIRUS's own browser: tools, the render fallback and the approval rules. */
  readonly browser: BrowserKit
  /** Where this turn's addresses came from; the policy asks about page links nobody offered. */
  readonly provenance: UrlProvenance
  readonly dirs: DataDirs
  readonly runTurn: RunTurn
  readonly totalMemBytes: number
}

export function dataDirs(dataDir: string): DataDirs {
  return {
    profiles: join(dataDir, 'profiles'),
    traces: join(dataDir, 'traces'),
    sessions: join(dataDir, 'sessions'),
    trash: join(dataDir, 'trash', 'sessions'),
    checkpoints: join(dataDir, 'checkpoints'),
    projects: join(dataDir, 'projects.json'),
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

/** The web search chain in the shape the social search takes (it does not depend on @sirus/web). */
export function socialWebSearch(chain: SearchChain): WebSearchFn {
  return async (query, options) => {
    const outcome = await chain.search(query, {
      limit: options.limit,
      ...(options.signal === undefined ? {} : { signal: options.signal }),
    })
    return outcome.results.map((hit) => ({
      title: hit.title,
      url: hit.url,
      snippet: hit.snippet,
      ...(hit.publishedAt === undefined ? {} : { publishedAt: hit.publishedAt }),
    }))
  }
}

/** The parts of the data folder that hold the server token, settings, history and undo copies. */
const PROTECTED_DATA_ENTRIES = [
  'server.json',
  'settings.json',
  'sessions',
  'projects.json',
  'checkpoints',
  'trash',
  'mcp-tasks',
  // The app grants and the helper: a model that could edit these could grant itself any app.
  'computer-grants.json',
  'helpers',
  // The browser's profile holds cookies and sessions, and its binary is what SIRUS launches.
  'browser',
] as const

/**
 * These entries of the data folder are protected (no writes) and secret (reads ask too). The
 * rest of the folder is not: the default workspace used to live in it and must stay usable.
 */
export function dataProtectedPaths(dataDir: string): readonly ProtectedPathSpec[] {
  return PROTECTED_DATA_ENTRIES.map((name) => ({
    path: join(dataDir, name),
    reason: "SIRUS's own data",
    secret: true,
  }))
}

function buildPolicy(
  config: SirusCoreConfig,
  platform: Platform,
  provenance: UrlProvenance,
  deps: SirusCoreDeps,
  scope: ScopeRoots,
  browser: BrowserKit,
) {
  const env: Env = { ...platform.env, HOME: platform.env.HOME ?? platform.os.homeDir }
  const gate = createPolicyGate({
    workspaceRoots: scope.roots,
    protectedPaths: dataProtectedPaths(config.dataDir),
    urlTools: { read_page: 'url', browser_open: 'url' },
    env,
    realpath: deps.realpath ?? realpathSync,
    ...(config.rules === undefined ? {} : { rules: config.rules }),
    shellTools: Object.fromEntries(policyHints.shellTools.map((h) => [h.tool, h.argName])),
    fileTools: Object.fromEntries(
      policyHints.fileTools.map((h) => [h.tool, { pathArgs: h.pathArgs, write: h.write }]),
    ),
  })
  const policy: PolicyGate = scope.confined
    ? confineWrites(gate)
    : {
        decide(call, tool, input) {
          const { decision, lines } = gate.assess(call, tool, input)
          return Promise.resolve(lines.length === 0 ? decision : { ...decision, lines })
        },
      }
  return browser.guard(withUrlProvenance(policy, provenance))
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
  const codingFor = (roots: readonly string[]) =>
    createCodingTools({ platform, checkpoints, workspaceRoots: roots, clock })
  const coding = codingFor(config.workspaceRoots)
  // Pages are untrusted addresses: read them through a fetch pinned to a vetted public address.
  // Tests that inject `fetch` get no DNS check, since nothing real is contacted.
  const provenance = createUrlProvenance()
  const lookup: LookupAll = (host, opts) =>
    deps.fetch === undefined ? dnsLookup(host, opts) : Promise.resolve([])
  const browser = createBrowserKit({
    enabled: config.browser?.enabled === true,
    dataDir: config.dataDir,
    platform: platform.os.platform,
    provenance,
    lookup,
    // The download list and archive are fetched from Google's own hosts, not through the page reader.
    fetch: (url, init) => globalThis.fetch(url, init),
    now: () => clock.now(),
    shared: deps.browser,
  })
  const reader = createPageReader({
    fetch: deps.fetch === undefined ? createPinnedFetch() : fetch,
    ...(deps.fetch === undefined ? { lookup } : {}),
    ...(deps.webClock === undefined ? {} : { clock: deps.webClock }),
    ...(browser.escalate === undefined ? {} : { escalate: browser.escalate }),
  })
  const search = createSearchChain(searchProviders(config, fetch, platform.exec))
  const social = createSocialSearchTool(
    createSocialSearch({
      fetch,
      webSearch: socialWebSearch(search),
      x: { enabled: config.social?.x === true },
    }),
  )
  const computer = createComputerKit({
    availability: computerAvailability(config.computer?.enabled === true, platform.os.platform),
    screenAvailability: screenAvailability(config.screen?.enabled === true, platform.os.platform),
    dataDir: config.dataDir,
    helperPath: config.computer?.helperPath,
    env: platform.env,
    moduleDir: moduleDirOf(import.meta.url),
    clock,
    exec: platform.exec,
    platform: platform.os.platform,
    ...deps.computerHelper,
  })
  const awarenessFor = (scope: ScopeRoots): readonly ToolDefinition[] =>
    createOsAwarenessTools({
      exec: platform.exec,
      platform: platform.os.platform,
      homeDir: platform.os.homeDir,
      clock,
      dataDir: config.dataDir,
      // A project's chats only search that project's folders.
      ...(scope.confined ? { searchRoots: scope.roots } : {}),
      ...(computer.windowTitle === undefined ? {} : { windowTitle: computer.windowTitle }),
    })
  const defaultScope: ScopeRoots = { roots: config.workspaceRoots, confined: false }
  let scopes: ReadonlyMap<string, ScopedTools> = new Map()
  const scoped = (scope: ScopeRoots): ScopedTools => {
    const key = JSON.stringify([scope.confined, ...scope.roots])
    const known = scopes.get(key)
    if (known !== undefined) return known
    const made: ScopedTools = {
      policy: buildPolicy(config, platform, provenance, deps, scope, browser),
      coding: codingFor(scope.roots),
      awareness: awarenessFor(scope),
    }
    scopes = new Map([...scopes, [key, made]])
    return made
  }
  return {
    clock,
    idGen: deps.idGen ?? randomIdGen,
    provider: buildProvider(config, deps),
    profiles: createProfileStore(dirs.profiles),
    trace: createJsonlTraceSink({ dir: dirs.traces, clock }),
    checkpoints,
    platform,
    policy: scoped(defaultScope).policy,
    scoped,
    kit: {
      getTime: createGetTimeTool(clock),
      coding,
      web: observeSearchResults([...createWebTools({ search, reader }), social], provenance),
      computer,
      awareness: scoped(defaultScope).awareness,
      screen: computer.screenTools(),
      browser: () => browser.tools(),
    },
    skills: createSkillStore({
      globalDir:
        config.skills?.globalDir ?? globalSkillsDir(platform.env.HOME ?? platform.os.homeDir),
      disabled: config.skills?.disabled ?? [],
      trustedProjects: config.skills?.trustedProjects ?? [],
      now: () => clock.now(),
    }),
    memory: createMemoryKit({
      brain: deps.brain,
      brainSource: deps.brainSource,
      dataDir: config.dataDir,
    }),
    reader,
    browser,
    provenance,
    dirs,
    runTurn: deps.runTurn ?? runTurn,
    totalMemBytes: deps.totalMemBytes ?? totalmem(),
  }
}
