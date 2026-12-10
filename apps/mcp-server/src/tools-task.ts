import type { McpServer, ServerContext } from '@modelcontextprotocol/server'
import { z } from 'zod'
import { SKILLS } from '@sirus/runtime'
import { TaskModeSchema, isTerminalState, type TaskMode } from './task-types.js'
import type { StartInput, TaskEngine, TaskSnapshot } from './task-engine.js'
import { DEFAULT_LINES, errorResult, okResult, taskView } from './views.js'

export const RUN_TOOL = 'sirus_run_task'

/** An agent over MCP may only make a task ask more: the looser modes stay the owner's to choose. */
export const McpPermissionModeSchema = z.enum(['ask', 'smart', 'plan'], {
  error: 'permissionMode must be ask, smart or plan. Only the owner can pick edits or auto.',
})

export const RunTaskArgsSchema = z.strictObject({
  prompt: z.string().trim().min(1).describe('What you want SIRUS to do, in plain words.'),
  skill: z
    .enum(SKILLS)
    .optional()
    .describe(
      'chat, code, research, computer (use apps on this Mac; only when the owner turned it on), or auto (default: SIRUS picks from the prompt).',
    ),
  model: z.string().min(1).optional().describe('An installed model name; see sirus_models.'),
  numCtx: z.number().int().min(512).optional().describe('Context size in tokens.'),
  projectId: z.string().min(1).optional().describe('A project id from sirus_list_projects.'),
  permissionMode: McpPermissionModeSchema.optional().describe(
    "How much SIRUS asks first, tighten only: ask (everything), smart (changes ask; the default) or plan (changes nothing, replies with a plan). The looser modes edits and auto are not available here; only the owner can pick them. Unset uses the owner's default.",
  ),
  mode: TaskModeSchema.optional().describe(
    'blocking (default): the call waits and streams progress. poll: returns a task id at once. ' +
      'tasks: the MCP tasks extension (only if your client declared it).',
  ),
})

export type RunTaskArgs = z.infer<typeof RunTaskArgsSchema>

/** The engine's start input from the tool's arguments. */
export function toStartInput(args: RunTaskArgs, mode: TaskMode): StartInput {
  return {
    prompt: args.prompt,
    skill: args.skill,
    model: args.model,
    numCtx: args.numCtx,
    projectId: args.projectId,
    permissionMode: args.permissionMode,
    mode,
  }
}

export interface TaskToolsDeps {
  readonly engine: TaskEngine
  readonly floors: readonly string[]
  /** Whether the connected client declared the tasks extension on this request. */
  readonly clientHasTasks: (ctx: ServerContext) => boolean
}

const TASK_ID = z.string().min(1).describe('The task id from sirus_run_task.')
const snapshotText = (deps: TaskToolsDeps, snapshot: TaskSnapshot, lines?: number) =>
  okResult(taskView(snapshot, deps.floors, lines))

/** What the call should do when the client did not choose a mode. */
export function resolveMode(requested: TaskMode | undefined, hasTasks: boolean): TaskMode {
  return requested ?? (hasTasks ? 'tasks' : 'blocking')
}

const needsAnswer = (snapshot: TaskSnapshot): boolean =>
  snapshot.state === 'input_required' || isTerminalState(snapshot.state)

async function runBlocking(
  deps: TaskToolsDeps,
  started: TaskSnapshot,
  ctx: ServerContext,
): Promise<TaskSnapshot> {
  const taskId = started.entry.record.taskId
  const token = ctx.mcpReq._meta?.progressToken
  let sent = started.entry.lineTotal
  const off = deps.engine.watch(taskId, (snapshot) => {
    const fresh = snapshot.entry.lineTotal - sent
    if (token === undefined || fresh <= 0) return
    const lines = snapshot.entry.lines.slice(-fresh)
    sent = snapshot.entry.lineTotal
    for (const [index, message] of lines.entries()) {
      // A closed pipe must not crash the server, so a failed send is dropped.
      ctx.mcpReq
        .notify({
          method: 'notifications/progress',
          params: {
            progressToken: token,
            progress: snapshot.entry.lineTotal - lines.length + index + 1,
            message,
          },
        })
        .catch(() => undefined)
    }
  })
  const onAbort = (): void => {
    void deps.engine.cancel(taskId).catch(() => undefined)
  }
  ctx.mcpReq.signal.addEventListener('abort', onAbort, { once: true })
  try {
    return await deps.engine.waitFor(taskId, needsAnswer, { signal: ctx.mcpReq.signal })
  } finally {
    off()
    ctx.mcpReq.signal.removeEventListener('abort', onAbort)
  }
}

function registerRun(server: McpServer, deps: TaskToolsDeps): void {
  const { engine } = deps
  server.registerTool(
    RUN_TOOL,
    {
      description:
        'Hand SIRUS a task (research, coding, or a plain chat answer) and let it work on its own ' +
        'machine. In blocking mode (default) this call returns when the task finishes or needs ' +
        'an answer: if state is "input_required", show the pending card to your user, then call ' +
        'sirus_answer, then sirus_task_status to continue. In poll mode it returns a taskId at ' +
        'once; follow it with sirus_task_status.',
      inputSchema: RunTaskArgsSchema,
    },
    async (args, ctx) => {
      try {
        const mode = resolveMode(args.mode, deps.clientHasTasks(ctx))
        if (mode === 'tasks') {
          throw new Error(
            'mode "tasks" needs a client that declares io.modelcontextprotocol/tasks.',
          )
        }
        const started = await engine.start(toStartInput(args, mode))
        const result = mode === 'poll' ? started : await runBlocking(deps, started, ctx)
        return snapshotText(deps, result)
      } catch (error) {
        return errorResult(error)
      }
    },
  )
}

function registerStatus(server: McpServer, deps: TaskToolsDeps): void {
  const { engine } = deps
  server.registerTool(
    'sirus_task_status',
    {
      description:
        'Where a SIRUS task is: state (working, input_required, completed, failed, cancelled, ' +
        'interrupted), its latest progress lines, the pending card or question with its items, ' +
        'and the result when done. Set waitMs to wait for the next change instead of polling. ' +
        'Works after SIRUS restarts; a turn cut off by a restart reads "interrupted".',
      inputSchema: z.strictObject({
        taskId: TASK_ID,
        waitMs: z.number().int().min(0).max(30_000).optional().describe('Wait up to this long.'),
        maxLines: z.number().int().min(0).max(40).optional().describe('Progress lines to return.'),
      }),
    },
    async ({ taskId, waitMs, maxLines }, ctx) => {
      try {
        const seen = (await engine.get(taskId)).entry.lineTotal
        const snapshot =
          waitMs === undefined || waitMs === 0
            ? await engine.get(taskId)
            : await engine.waitFor(taskId, (s) => needsAnswer(s) || s.entry.lineTotal > seen, {
                timeoutMs: waitMs,
                signal: ctx.mcpReq.signal,
              })
        return snapshotText(deps, snapshot, maxLines ?? DEFAULT_LINES)
      } catch (error) {
        return errorResult(error)
      }
    },
  )
}

function registerAnswer(server: McpServer, deps: TaskToolsDeps): void {
  const { engine } = deps
  server.registerTool(
    'sirus_answer',
    {
      description:
        'Answer the card or question a task is waiting on. For an approval card give askId and ' +
        'either decision (approve_all, deny_all, partial), or itemIds (exactly the items the ' +
        "user approved; the rest are denied), or the user's own words as text (SIRUS reads them " +
        'and may ask "is that right?"; answer that with its askId and choice yes or no). For a ' +
        'question give askId and choice or text.',
      inputSchema: z.strictObject({
        taskId: TASK_ID,
        askId: z.string().min(1).describe('The pending card or question id.'),
        decision: z.enum(['approve_all', 'deny_all', 'partial']).optional(),
        itemIds: z.array(z.string().min(1)).optional().describe('Approved item ids.'),
        choice: z.string().min(1).optional(),
        text: z.string().min(1).optional(),
      }),
    },
    async ({ taskId, ...input }) => {
      try {
        const result = await engine.answer(taskId, input)
        const snapshot = await engine.get(taskId)
        return okResult({ answer: result, task: taskView(snapshot, deps.floors, 3) })
      } catch (error) {
        return errorResult(error)
      }
    },
  )
}

function registerSteer(server: McpServer, deps: TaskToolsDeps): void {
  const { engine } = deps
  server.registerTool(
    'sirus_steer',
    {
      description: 'Send a running task an extra instruction. SIRUS reads it at its next step.',
      inputSchema: z.strictObject({ taskId: TASK_ID, text: z.string().trim().min(1) }),
    },
    async ({ taskId, text }) => {
      try {
        await engine.steer(taskId, text)
        return okResult({ taskId, steered: true })
      } catch (error) {
        return errorResult(error)
      }
    },
  )
}

function registerCancel(server: McpServer, deps: TaskToolsDeps): void {
  const { engine } = deps
  server.registerTool(
    'sirus_task_cancel',
    {
      description:
        'Stop a task. Work already done stays on disk (SIRUS can undo file changes). A task that ' +
        'already finished keeps its state.',
      inputSchema: z.strictObject({ taskId: TASK_ID }),
    },
    async ({ taskId }) => {
      try {
        return snapshotText(deps, await engine.cancel(taskId), 3)
      } catch (error) {
        return errorResult(error)
      }
    },
  )
}

export function registerTaskTools(server: McpServer, deps: TaskToolsDeps): void {
  registerRun(server, deps)
  registerStatus(server, deps)
  registerAnswer(server, deps)
  registerSteer(server, deps)
  registerCancel(server, deps)
}
