import type { Settings } from '@sirus/app-api'
import type { Clock, ModelProvider } from '@sirus/contracts'
import type { BrainFs } from '@sirus/memory'
import type { probeModel } from '@sirus/models'
import type { ExecFn } from '@sirus/platform'
import type { FetchLike } from '@sirus/provider'
import type { PermissionsDeps } from '@sirus/runtime'
import type { LookupAll } from '@sirus/web'

/** Where setup reads and saves the app settings. The server and the CLI each pass their own. */
export interface SettingsPort {
  load(): Promise<Settings>
  save(next: Settings): Promise<Settings>
  /**
   * Run a read-then-save with no other save in between. Absent means the port cannot promise it
   * (tests with one caller).
   */
  exclusive?<T>(work: () => Promise<T>): Promise<T>
}

export type Env = Readonly<Record<string, string | undefined>>

/** Everything setup needs from the machine. Tests pass fakes for all of it. */
export interface SetupDeps {
  readonly settings: SettingsPort
  readonly fetch: FetchLike
  readonly env: Env
  readonly platform: NodeJS.Platform
  /** `process.arch`. Faster Mac builds are offered only on `arm64`; absent means GGUF only. */
  readonly arch?: string
  readonly homeDir: string
  /** SIRUS's data folder (profiles, helper, settings). */
  readonly dataDir: string
  readonly totalMemBytes: number
  readonly clock: Clock
  /** Resolves a host name to its addresses (to refuse SearXNG addresses that lead to metadata). */
  readonly lookup?: LookupAll
  /** Runs programs without a shell (the permissions step uses it). */
  readonly exec: ExecFn
  /** True once SIRUS's own local search tools are installed (the server knows; default false). */
  readonly localToolsReady?: () => boolean
  readonly probe: typeof probeModel
  /** The model provider for the saved runtime. Default: the real adapters. */
  readonly createProvider?: (runtime: Settings['runtime'], fetch: FetchLike) => ModelProvider
  /** The brain's file system (tests pass a fake). */
  readonly brainFs?: BrainFs
  /** Replaces file checks and the helper start-up for the permissions check (tests). */
  readonly permissions?: Pick<PermissionsDeps, 'connect' | 'trust' | 'exists' | 'moduleDir'>
}
