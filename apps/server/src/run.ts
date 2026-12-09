import { mkdir, rm, writeFile, chmod } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { createSirusCore, resolveSirusHome } from '@sirus/runtime'
import { APP_ORIGINS, type ServerArgs } from './args.js'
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
  await mkdir(defaultWorkspace(dataDir), { recursive: true })
  const build = (settings: Parameters<typeof toCoreConfig>[0]) =>
    createSirusCore(toCoreConfig(settings, dataDir, env))

  const defaults = defaultSettings(env)
  const holder: { current?: ReturnType<typeof createCoreSwitch> } = {}
  const store = createFileSettingsStore({
    path: join(dataDir, 'settings.json'),
    defaults,
    validate: (settings) => {
      assertValidSettings(settings, dataDir, env)
    },
    onSaved: (settings) => {
      holder.current?.replace(build(settings))
    },
  })
  const core = createCoreSwitch(build(await store.load()))
  holder.current = core

  const server = createAppServer({
    core,
    settingsStore: store,
    version: options.version,
    allowedOrigins: [...APP_ORIGINS, ...args.devOrigins],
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
      await rm(serverFile, { force: true })
    },
  }
}
