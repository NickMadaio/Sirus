import { z } from 'zod'
import { IdSchema, TaskRecordSchema, type TaskRecord } from '@sirus/contracts'

export const TASK_MODES = ['tasks', 'blocking', 'poll'] as const
export const TaskModeSchema = z.enum(TASK_MODES)
export type TaskMode = z.infer<typeof TaskModeSchema>

/** The most progress lines kept per task. */
export const MAX_LINES = 40

/** A task as it is saved: the contract record plus what the MCP layer needs. */
export const TaskEntrySchema = z.strictObject({
  version: z.literal(1),
  record: TaskRecordSchema,
  sessionId: IdSchema,
  prompt: z.string(),
  mode: TaskModeSchema,
  /** The newest progress lines, oldest first. */
  lines: z.array(z.string()).max(MAX_LINES),
  /** Every line ever added, so a watcher can tell which are new. */
  lineTotal: z.number().int().nonnegative(),
})

/** The saved entry with its contract record read-only, like every contract value. */
export interface TaskEntry {
  readonly version: 1
  readonly record: TaskRecord
  readonly sessionId: string
  readonly prompt: string
  readonly mode: TaskMode
  readonly lines: readonly string[]
  readonly lineTotal: number
}

/** What a client sees. `interrupted` is a task whose server went away mid-turn. */
export type TaskState =
  'working' | 'input_required' | 'completed' | 'failed' | 'cancelled' | 'interrupted'

const TERMINAL: ReadonlySet<TaskState> = new Set([
  'completed',
  'failed',
  'cancelled',
  'interrupted',
])

export const isTerminalState = (state: TaskState): boolean => TERMINAL.has(state)

export type { TaskRecord }
