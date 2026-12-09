import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { SirusError, type Ask, type Clock, type ToolDefinition } from '@sirus/contracts'
import {
  DEFAULT_DENY_LIST,
  createAppBroker,
  createComputerTools,
  createGrantStore,
  createHelperClient,
  spawnHelperTransport,
  type AppBroker,
  type HelperClient,
} from '@sirus/computer'
import type { ComputerAvailability } from './computer-availability.js'
import { GRANTS_FILE, createGrantsFile } from './grants-file.js'
import { discoverHelper } from './helper-discovery.js'
import { createLazyHelper, type LazyHelper } from './lazy-helper.js'

/** What a turn takes from the computer package: tools wired to this core's helper and grants. */
export interface ComputerKit {
  readonly availability: ComputerAvailability
  /**
   * The computer tools for one turn. They ask through that turn's `ask`, so app cards and
   * sensitive-action cards reach the same surface as every other approval. Fails with
   * `unsupported` when the skill is off or this is not a Mac.
   */
  prepare(ask: Ask): Promise<readonly ToolDefinition[]>
  /** Stop the helper, if one was started. */
  close(): void
  /** Whether a helper process is up (for tests and status). */
  readonly helperRunning: boolean
}

export interface ComputerKitOptions {
  readonly availability: ComputerAvailability
  readonly dataDir: string
  readonly helperPath: string | undefined
  readonly env: Readonly<Record<string, string | undefined>>
  readonly moduleDir: string
  readonly clock: Clock
  /** Replaces the real process spawn (tests). */
  readonly connect?: (path: string) => HelperClient
  readonly exists?: (path: string) => boolean
  readonly sleep?: (ms: number) => Promise<void>
}

const realSleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

const spawnClient = (path: string): HelperClient =>
  createHelperClient({ transport: spawnHelperTransport(path) })

export function createComputerKit(options: ComputerKitOptions): ComputerKit {
  const { availability } = options
  const exists = options.exists ?? existsSync
  let helper: LazyHelper | undefined
  let broker: Promise<AppBroker> | undefined

  const lazyHelper = (): LazyHelper => {
    helper ??= createLazyHelper({
      locate: () =>
        discoverHelper({
          explicit: options.helperPath,
          env: options.env,
          dataDir: options.dataDir,
          moduleDir: options.moduleDir,
          exists,
        }),
      connect: options.connect ?? spawnClient,
    })
    return helper
  }
  const appBroker = (): Promise<AppBroker> => {
    broker ??= createGrantStore({
      persistence: createGrantsFile(join(options.dataDir, GRANTS_FILE)),
      denyList: DEFAULT_DENY_LIST,
    }).then((store) => createAppBroker(store, DEFAULT_DENY_LIST))
    return broker
  }

  return {
    availability,
    get helperRunning() {
      return helper?.running === true
    },
    async prepare(ask) {
      if (!availability.available) throw new SirusError('unsupported', availability.reason)
      return createComputerTools({
        helper: lazyHelper(),
        broker: await appBroker(),
        ask,
        clock: options.clock,
        sleep: options.sleep ?? realSleep,
        // Screenshots are not passed to models yet, so the tools read by OCR.
        hasVision: false,
      })
    },
    close() {
      helper?.close()
    },
  }
}
