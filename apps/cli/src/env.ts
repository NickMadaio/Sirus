import type { Clock, IdGen, ModelProvider, RunTurn, ToolRegistry } from '@sirus/contracts'
import type { probeModel } from '@sirus/models'
import type { ExecFn } from '@sirus/platform'
import type { FetchLike } from '@sirus/provider'
import type { SetupDeps } from '@sirus/setup'
import type { Interrupts } from './interrupt.js'
import type { LineReader } from './line-queue.js'
import type { RuntimeConfig } from './config.js'

/** Everything the commands need from the machine. Tests pass fakes for all of it. */
export interface CliEnv {
  readonly vars: Readonly<Record<string, string | undefined>>
  readonly platform: NodeJS.Platform
  /** `process.arch` (setup offers faster Mac builds on Apple silicon). */
  readonly arch?: string
  readonly homeDir: string
  readonly cwd: string
  readonly isTty: boolean
  readonly totalMemBytes: number
  /** Memory the OS could give a new process right now (`os.freemem`). */
  readonly freeMemBytes: () => number
  readonly fetch: FetchLike
  readonly clock: Clock
  readonly idGen: IdGen
  /** Lines the user types (stdin). */
  readonly lines: LineReader
  readonly interrupts: Interrupts
  readonly createProvider: (config: RuntimeConfig, fetch: FetchLike) => ModelProvider
  readonly probe: typeof probeModel
  readonly runTurn: RunTurn
  /** The tools a chat offers. M1 ships the demo set only. */
  readonly createTools: (clock: Clock) => ToolRegistry
  /** Runs programs without a shell (setup looks for `uv`). */
  readonly exec: ExecFn
  /** Replaces parts of the setup wiring (tests). */
  readonly setup?: Partial<SetupDeps>
}
