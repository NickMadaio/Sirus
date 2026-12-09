export { createCodingTools, type CodingToolOptions } from './create-coding-tools.js'
export { policyHints, type FileHint, type PolicyHints, type ShellHint } from './policy-hints.js'
export {
  createCheckpointStore,
  type CheckpointEntry,
  type CheckpointStore,
  type CheckpointSummary,
  type UndoResult,
} from './checkpoints.js'
export { checkAfterEdit, type CheckOptions, type CheckReport } from './check-after-edit.js'
export type { CodingToolDeps } from './deps.js'
export { applyEdits, type Edit } from './apply-edits.js'
export { unifiedDiff } from './diff.js'
export { buildShellEnv } from './run-shell.js'
export {
  createOsAwarenessTools,
  NOT_AVAILABLE_MESSAGE,
  type FrontAppInfo,
  type OsAwarenessDeps,
} from './os-awareness/index.js'
