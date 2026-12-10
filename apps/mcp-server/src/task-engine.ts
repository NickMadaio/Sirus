import { randomUUID } from 'node:crypto'
import {
  isTerminalTurnState,
  toSirusError,
  type AskRequest,
  SirusError,
  type PermissionMode,
  type TurnEvent,
} from '@sirus/contracts'
import type { AnswerResult, SirusCore, StartTurnOptions, StartedTurn } from '@sirus/runtime'
import { applyEvent } from './task-events.js'
import type { TaskStore } from './task-store.js'
import {
  createTaskRegistry,
  type Live,
  type TaskRegistry,
  type TaskSnapshot,
} from './task-registry.js'
import { isTerminalState, type TaskEntry, type TaskMode } from './task-types.js'

export type { TaskSnapshot } from './task-registry.js'
import type { Logger } from './logger.js'

export interface StartInput {
  readonly prompt: string
  readonly skill?: StartTurnOptions['skill'] | undefined
  readonly model?: string | undefined
  readonly numCtx?: number | undefined
  readonly projectId?: string | undefined
  /** How much the task asks first; absent uses the default from settings. */
  readonly permissionMode?: Extract<PermissionMode, 'ask' | 'smart' | 'plan'> | undefined
  readonly mode: TaskMode
}

export interface AnswerInput {
  readonly askId: string
  readonly decision?: 'approve_all' | 'deny_all' | 'partial' | undefined
  readonly itemIds?: readonly string[] | undefined
  readonly choice?: string | undefined
  readonly text?: string | undefined
}

export interface TaskEngine {
  start(input: StartInput): Promise<TaskSnapshot>
  get(taskId: string): Promise<TaskSnapshot>
  answer(taskId: string, input: AnswerInput): Promise<AnswerResult>
  steer(taskId: string, text: string): Promise<void>
  cancel(taskId: string): Promise<TaskSnapshot>
  /** Hear every change to one live task. Returns the unsubscribe. */
  watch(taskId: string, listener: (snapshot: TaskSnapshot) => void): () => void
  /** Resolves with the first snapshot `until` accepts, or the latest one on timeout or abort. */
  waitFor(
    taskId: string,
    until: (snapshot: TaskSnapshot) => boolean,
    options?: { readonly signal?: AbortSignal; readonly timeoutMs?: number },
  ): Promise<TaskSnapshot>
  /** Cancel every live task and wait for them to settle. Returns how many were live. */
  cancelAll(): Promise<number>
}

export interface TaskEngineOptions {
  readonly core: SirusCore
  readonly store: TaskStore
  readonly logger: Logger
  readonly now?: () => Date
  readonly newId?: () => string
}

const TITLE_LENGTH = 60
const SETTLE_MS = 5000
const MAX_TIMER_MS = 2 ** 31 - 1

const titleOf = (prompt: string): string => {
  const line = prompt.trim().split('\n')[0] ?? ''
  return line.length > TITLE_LENGTH ? `${line.slice(0, TITLE_LENGTH - 1)}…` : line
}

interface Ctx {
  readonly core: SirusCore
  readonly registry: TaskRegistry
  readonly logger: Logger
  readonly now: () => Date
  readonly newId: () => string
}

export function createTaskEngine(options: TaskEngineOptions): TaskEngine {
  const registry = createTaskRegistry(options.core, options.store, options.logger)
  const ctx: Ctx = {
    core: options.core,
    registry,
    logger: options.logger,
    now: options.now ?? (() => new Date()),
    newId: options.newId ?? ((): string => `task_${randomUUID()}`),
  }
  const get = async (taskId: string): Promise<TaskSnapshot> =>
    registry.snapshotOf(await registry.entryOf(taskId))
  return {
    start: (input) => startTask(ctx, input),
    get,
    async answer(taskId, input) {
      await registry.entryOf(taskId)
      const { turnId } = registry.requireLive(taskId)
      return ctx.core.answer(turnId, payloadFor(ctx.core.pendingAsk(turnId), input))
    },
    async steer(taskId, text) {
      await registry.entryOf(taskId)
      ctx.core.steer(registry.requireLive(taskId).turnId, text)
    },
    cancel: (taskId) => cancelTask(ctx, taskId),
    watch: (taskId, listener) => registry.watch(taskId, listener),
    waitFor: (taskId, until, waitOptions) => waitForTask(ctx, taskId, until, waitOptions),
    cancelAll: () => cancelAllTasks(ctx),
  }
}

async function startTask(ctx: Ctx, input: StartInput): Promise<TaskSnapshot> {
  const requested = input.permissionMode as PermissionMode | undefined
  if (requested === 'edits' || requested === 'auto') {
    throw new SirusError(
      'validation',
      'An MCP task may only tighten permissions: ask, smart or plan.',
    )
  }
  const { core, registry } = ctx
  const session = await core.sessions.create({
    title: titleOf(input.prompt),
    ...(input.projectId === undefined ? {} : { projectId: input.projectId }),
  })
  if (input.permissionMode !== undefined) {
    await core.sessions.update(session.id, { mode: input.permissionMode })
  }
  const started = await core.startTurn(session.id, {
    text: input.prompt,
    ...(input.skill === undefined ? {} : { skill: input.skill }),
    ...(input.model === undefined ? {} : { model: input.model }),
    ...(input.numCtx === undefined ? {} : { numCtx: input.numCtx }),
  })
  const stamp = ctx.now().toISOString()
  const taskId = ctx.newId()
  const entry: TaskEntry = {
    version: 1,
    record: {
      taskId,
      turnId: started.turnId,
      state: 'working',
      lastSeq: -1,
      createdAt: stamp,
      updatedAt: stamp,
    },
    sessionId: session.id,
    prompt: input.prompt,
    mode: input.mode,
    lines: [],
    lineTotal: 0,
  }
  registry.addLive(taskId, { turnId: started.turnId, done: started.done })
  const snapshot = registry.put(entry)
  void pump(ctx, taskId, started)
  return snapshot
}

/** Fold the turn's events into the task until it ends, then close the task out. */
async function pump(ctx: Ctx, taskId: string, started: StartedTurn): Promise<void> {
  const { registry } = ctx
  try {
    for await (const event of started.events) {
      const entry = registry.cached(taskId)
      if (entry !== undefined) registry.put(applyEvent(entry, event, ctx.now().toISOString()))
    }
  } catch (error) {
    ctx.logger.error(`task ${taskId} stream failed: ${toSirusError(error).message}`)
  }
  await started.done
  finish(ctx, taskId)
  await registry.flush(taskId)
}

function finish(ctx: Ctx, taskId: string): void {
  const { registry } = ctx
  const entry = registry.cached(taskId)
  if (entry !== undefined && !isTerminalTurnState(entry.record.state)) {
    // A stream that ended without a terminal event is reported as a failure, never as running.
    const stamp = ctx.now().toISOString()
    registry.put(applyEvent(entry, endedEvent(entry, stamp), stamp))
  }
  registry.forget(taskId)
  const last = registry.cached(taskId)
  if (last !== undefined) registry.put(last)
}

async function cancelTask(ctx: Ctx, taskId: string): Promise<TaskSnapshot> {
  const { registry } = ctx
  const entry = await registry.entryOf(taskId)
  const running = registry.liveFor(taskId)
  if (running === undefined) return registry.snapshotOf(entry)
  ctx.core.cancel(running.turnId)
  await settle(ctx, [[taskId, running]])
  return registry.snapshotOf(registry.cached(taskId) ?? entry)
}

async function cancelAllTasks(ctx: Ctx): Promise<number> {
  const running = ctx.registry.liveTasks()
  for (const [, task] of running) {
    try {
      ctx.core.cancel(task.turnId)
    } catch {
      // Already ended.
    }
  }
  await settle(ctx, running)
  await ctx.registry.flush()
  return running.length
}

/** Wait (a few seconds at most) for cancelled turns to end and their tasks to be closed out. */
async function settle(ctx: Ctx, tasks: readonly (readonly [string, Live])[]): Promise<void> {
  const ended = Promise.all(tasks.map(([, task]) => task.done))
  await Promise.race([ended, delay(SETTLE_MS)])
  const closed = (async (): Promise<void> => {
    while (tasks.some(([id]) => ctx.registry.liveFor(id) !== undefined)) await delay(10)
  })()
  await Promise.race([closed, delay(SETTLE_MS)])
}

function waitForTask(
  ctx: Ctx,
  taskId: string,
  until: (snapshot: TaskSnapshot) => boolean,
  options: { readonly signal?: AbortSignal; readonly timeoutMs?: number } = {},
): Promise<TaskSnapshot> {
  const { registry } = ctx
  return registry.entryOf(taskId).then((entry) => {
    const first = registry.snapshotOf(entry)
    if (until(first)) return first
    return new Promise<TaskSnapshot>((resolve) => {
      let latest = first
      const done = (snapshot: TaskSnapshot): void => {
        off()
        clearTimeout(timer)
        options.signal?.removeEventListener('abort', onStop)
        resolve(snapshot)
      }
      const onStop = (): void => {
        done(latest)
      }
      const off = registry.watch(taskId, (snapshot) => {
        latest = snapshot
        if (until(snapshot) || isTerminalState(snapshot.state)) done(snapshot)
      })
      const timer = setTimeout(onStop, options.timeoutMs ?? MAX_TIMER_MS)
      if (options.signal?.aborted === true) onStop()
      else options.signal?.addEventListener('abort', onStop, { once: true })
    })
  })
}

const delay = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms).unref()
  })

function endedEvent(entry: TaskEntry, ts: string): TurnEvent {
  return {
    turnId: entry.record.turnId,
    seq: entry.record.lastSeq + 1,
    ts,
    type: 'turn.state',
    state: 'failed',
    reason: 'The turn ended without saying how.',
  }
}

/** The core's answer payload for what the client said about the card or question now showing. */
export function payloadFor(pending: AskRequest | undefined, input: AnswerInput): unknown {
  const isCard = pending?.kind === 'approval' && pending.request.id === input.askId
  if (isCard) {
    const decision =
      input.decision ?? (input.itemIds === undefined ? undefined : ('partial' as const))
    return {
      kind: 'approval',
      askId: input.askId,
      ...(decision === undefined ? {} : { decision }),
      ...(input.itemIds === undefined ? {} : { itemIds: input.itemIds }),
      ...(input.text === undefined ? {} : { text: input.text }),
    }
  }
  return {
    kind: 'question',
    askId: input.askId,
    ...(input.choice === undefined ? {} : { choice: input.choice }),
    ...(input.text === undefined ? {} : { text: input.text }),
  }
}
