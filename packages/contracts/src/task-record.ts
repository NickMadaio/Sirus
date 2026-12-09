import { z } from 'zod'
import { AskRequestSchema } from './ask.js'
import { SirusErrorDataSchema } from './errors.js'
import { IdSchema, IsoTimestampSchema, type Contract } from './primitives.js'
import { TurnResultSchema } from './turn-result.js'
import { TurnStateSchema, isTerminalTurnState } from './turn-state.js'

export const TaskProgressSchema = z
  .strictObject({ done: z.number().int().nonnegative(), total: z.number().int().positive() })
  .refine((progress) => progress.done <= progress.total, { error: 'done exceeds total' })

type TaskShape = z.infer<typeof TaskShapeSchema>

const TaskShapeSchema = z.strictObject({
  taskId: IdSchema,
  turnId: IdSchema,
  state: TurnStateSchema,
  /** One line for pollers, e.g. "step 3/10: refactor". */
  statusMessage: z.string().optional(),
  progress: TaskProgressSchema.optional(),
  /** What the task waits on while `waiting_input` / `waiting_approval`. */
  pending: AskRequestSchema.optional(),
  /** Seq of the last event written to the session log; -1 before any event. */
  lastSeq: z.number().int().min(-1),
  result: TurnResultSchema.optional(),
  error: SirusErrorDataSchema.optional(),
  createdAt: IsoTimestampSchema,
  updatedAt: IsoTimestampSchema,
})

function taskProblem(task: TaskShape): string | undefined {
  if (task.state === 'waiting_input' && task.pending?.kind !== 'question') {
    return 'waiting_input needs a pending question'
  }
  if (task.state === 'waiting_approval' && task.pending?.kind !== 'approval') {
    return 'waiting_approval needs a pending approval'
  }
  if (isTerminalTurnState(task.state) && task.pending !== undefined) {
    return 'a finished task cannot be pending'
  }
  if (task.state === 'done' && task.result === undefined) return 'a done task needs its result'
  if (task.state === 'failed' && task.error === undefined) return 'a failed task needs its error'
  return undefined
}

/**
 * A long-running task's state, persisted by the session store so a client
 * (e.g. ORION over MCP) can poll it after either side restarts.
 */
export const TaskRecordSchema = TaskShapeSchema.superRefine((task, ctx) => {
  const problem = taskProblem(task)
  if (problem !== undefined) ctx.addIssue({ code: 'custom', message: problem, path: ['state'] })
})

export type TaskRecord = Contract<typeof TaskRecordSchema>
