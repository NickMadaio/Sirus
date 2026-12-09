import type { Clock } from '@sirus/contracts'
import type { Platform } from '@sirus/platform'
import type { CheckpointStore } from './checkpoints.js'

/** What the coding tools are built from. */
export interface CodingToolDeps {
  readonly platform: Platform
  readonly checkpoints: CheckpointStore
  /** Folders the user works in; used to show short relative paths. */
  readonly workspaceRoots: readonly string[]
  readonly clock: Clock
}
