import { mkdirSync } from 'node:fs'
import { mkdir, rm, writeFile, chmod } from 'node:fs/promises'
import { lookup as dnsLookup } from 'node:dns/promises'
import { homedir, totalmem } from 'node:os'
import { join } from 'node:path'
import { SEARCH_KEY_PROVIDERS } from '@sirus/app-api'
import { systemClock } from '@sirus/contracts'
import { createBrowserManager, extractZip } from '@sirus/browser'
import { createOwnership, probeModel } from '@sirus/models'
import { cacheSecrets, createSecretStore, nodeExec } from '@sirus/platform'
import { createBrainSource, createSirusCore, resolveSirusHome } from '@sirus/runtime'
import { createSearchToolsManager } from '@sirus/search-tools'
import { decisionModelFor } from '@sirus/decision'
import { builtinModelFor, createSetupService, type SetupDeps } from '@sirus/setup'
import { checkHost, createSearchLimits } from '@sirus/web'
import { APP_ORIGINS, type ServerArgs } from './args.js'
import { createBrainService } from './brain-service.js'
import { createBrowserService } from './browser-service.js'
import { createSearchToolsService } from './search-tools-service.js'
import { createCoreSwitch } from './core-switch.js'
import { createAppServer, type Logger } from './server.js'
import {
  assertValidSettings,
  defaultSettings,
  defaultWorkspace,
  toCoreConfig,
  type Env,
} from './settings-config.js'
import { createFileSettingsStore } from './settings-store.js'

export interface RunningServer {
  readonly port: number
  readonly token: string
  readonly serverFile: string
  /** Cancel turns, close streams, remove server.json. */
  stop(): Promise<void>
}

export interface RunOptions {
  readonly args: ServerArgs
  readonly env: Env
  readonly version: string
  readonly logger: Logger
  /** The user's home folder, where the default workspace goes. Default: the real one. */
  readonly home?: string
  /** Replace parts of what first-run setup uses (tests pass a fake `fetch` and `probe`). */
  readonly setup?: Partial<SetupDeps>
}

/** Where the dev proxy finds the port and token. */
export async function writeServerFile(
  path: string,
  info: { readonly port: number; readonly token: string },
): Promise<void> {
  const body = { url: `http://127.0.0.1:${String(info.port)}`, ...info, pid: process.pid }
  await writeFile(path, `${JSON.stringify(body)}\n`, { mode: 0o600 })
  await chmod(path, 0o600)
}

/** Build the core from saved settings and the environment, and serve it on loopback. */
export async function startServer(options: RunOptions): Promise<RunningServer> {
  const { args, env } = options
  const dataDir =
    args.dataDir ?? resolveSirusHome({ vars: env, platform: process.platform, homeDir: homedir() })
  await mkdir(dataDir, { recursive: true })
  const home = options.home ?? homedir()
  // One registry for the life of the process: a settings change rebuilds the core, and the models
  // SIRUS loaded must not be forgotten (or the quit prompt would never offer to unload them).
  const ownership = createOwnership()
  // The brain's tools follow the brain path in settings, which can change without a new core.
  const brainSource = createBrainSource({ readPath: async () => (await store.load()).brainPath })
  // Search keys live in the OS keychain; reads are cached briefly and shared by every core and the routes.
  const secrets = cacheSecrets(createSecretStore(process.platform, nodeExec), {
    now: () => Date.now(),
  })
  // One browser for the life of the process: a download must survive a settings change that
  // rebuilds the core. It starts nothing until a tool needs it, and downloads only on request.
  const browser = createBrowserManager({
    dataDir,
    platform: process.platform,
    arch: process.arch,
    fetch: (url, init) => fetch(url, init),
    now: () => Date.now(),
    consent: async () => (await store.load()).browser?.enabled === true,
    vetHost: (host) => checkHost(host, (name, opts) => dnsLookup(name, opts)),
    // A page is never sent one of the keys SIRUS keeps.
    secretValues: () =>
      Promise.all(SEARCH_KEY_PROVIDERS.map((name) => secrets.get(name).catch(() => undefined))),
  })
  // Likewise for the local search tools: a download survives a settings change, and starts only
  // from the install route.
  const searchTools = createSearchToolsManager({
    dataDir,
    platform: process.platform,
    arch: process.arch,
    fetch: (url, init) => fetch(url, init),
    now: () => Date.now(),
    unzip: extractZip,
  })
  // The scraper's daily count and bot-check block, and Tavily's cooldown, belong to the process:
  // a settings save rebuilds the core but must not reset them. They are kept in search-state.json.
  const searchLimits = createSearchLimits({ file: join(dataDir, 'search-state.json') })
  // SIRUS's built-in model is the small role's pick unless the user chose another.
  const builtinFor = (settings: Parameters<typeof toCoreConfig>[0]): string =>
    builtinModelFor(totalmem(), settings.orchestratorModel).name
  const coreConfigFor = (settings: Parameters<typeof toCoreConfig>[0]) =>
    toCoreConfig(
      settings,
      dataDir,
      env,
      home,
      builtinFor(settings),
      decisionModelFor(settings.decisionModel).name,
    )
  const build = (settings: Parameters<typeof toCoreConfig>[0]) => {
    const config = coreConfigFor(settings)
    // The default workspace is made the first time a core needs it.
    if (settings.workspaceRoots.every((root) => root === '')) {
      mkdirSync(defaultWorkspace(home), { recursive: true })
    }
    return createSirusCore(config, {
      ownership,
      brainSource,
      browser,
      secrets,
      searchLimits,
      version: options.version,
    })
  }

  const defaults = defaultSettings(env)
  const holder: { current?: ReturnType<typeof createCoreSwitch> } = {}
  const store = createFileSettingsStore({
    path: join(dataDir, 'settings.json'),
    defaults,
    validate: (settings) => {
      assertValidSettings(settings, dataDir, env, home)
    },
    // First-run progress and the brain's path do not touch the running core: save them at once.
    affectsCore: (previous, next) =>
      JSON.stringify(coreConfigFor(previous)) !== JSON.stringify(coreConfigFor(next)),
    // A change waits for the running reply instead of racing it (see `createCoreSwitch`).
    guard: (work) => (holder.current === undefined ? work() : holder.current.whileIdle(work)),
    onSaved: (settings) => {
      holder.current?.replace(build(settings))
    },
  })
  const core = createCoreSwitch(build(await store.load()))
  holder.current = core

  const setup = createSetupService({
    settings: store,
    fetch: (url, init) => fetch(url, init),
    env,
    platform: process.platform,
    homeDir: home,
    dataDir,
    totalMemBytes: totalmem(),
    clock: systemClock,
    exec: nodeExec,
    localToolsReady: () => searchTools.state().status === 'ready',
    probe: probeModel,
    ...options.setup,
  })
  const brain = createBrainService({ settings: store, dataDir })
  const browserService = createBrowserService({ settings: store, manager: browser })
  const searchToolsService = createSearchToolsService({ settings: store, manager: searchTools })
  const server = createAppServer({
    core,
    settingsStore: store,
    setup,
    brain,
    browser: browserService,
    searchTools: searchToolsService,
    secrets,
    version: options.version,
    allowedOrigins: [...APP_ORIGINS, ...args.devOrigins],
    runtimeFetch: (url, init) => fetch(url, init),
    logger: options.logger,
  })
  const { port, token } = await server.listen(args.port ?? 0)
  const serverFile = join(dataDir, 'server.json')
  await writeServerFile(serverFile, { port, token })
  return {
    port,
    token,
    serverFile,
    async stop() {
      await core.close()
      await server.close()
      brain.close()
      await browserService.close()
      await searchToolsService.close()
      await rm(serverFile, { force: true })
    },
  }
}
