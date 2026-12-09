import { createSirusCore, type SirusCore } from '@sirus/runtime'
import { loadCoreConfig, resolveDataDir, type Env } from './config.js'
import type { Logger } from './logger.js'
import { createTaskEngine } from './task-engine.js'
import { createFileTaskStore } from './task-store.js'
import { serveSirus } from './server.js'

export interface RunOptions {
  readonly dataDir?: string | undefined
  readonly floors: readonly string[]
  readonly env: Env
  readonly version: string
  readonly logger: Logger
  /** Build the core yourself (tests). Default: the real core from the saved settings. */
  readonly core?: SirusCore
  readonly transport?: Parameters<typeof serveSirus>[0]['transport']
  readonly onClosed?: () => void
}

export interface RunningMcp {
  /** Cancel live tasks, close the core and the connection. */
  stop(): Promise<void>
}

/** Build the core and engine over the data folder and serve the one connection. */
export async function runMcpServer(options: RunOptions): Promise<RunningMcp> {
  const dataDir = resolveDataDir(options.dataDir, options.env)
  const core = options.core ?? createSirusCore({ ...(await loadCoreConfig(dataDir, options.env)) })
  const engine = createTaskEngine({
    core,
    store: createFileTaskStore(dataDir),
    logger: options.logger,
  })
  const handle = serveSirus({
    core,
    engine,
    floors: options.floors,
    version: options.version,
    logger: options.logger,
    ...(options.transport === undefined ? {} : { transport: options.transport }),
    ...(options.onClosed === undefined ? {} : { onClosed: options.onClosed }),
  })
  options.logger.info(`ready (data: ${dataDir})`)
  return {
    async stop() {
      await engine.cancelAll()
      await core.close()
      await handle.close()
    },
  }
}
