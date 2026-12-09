import { SirusError, toSirusError } from '@sirus/contracts'
import type { SirusCore } from '@sirus/runtime'
import type { Logger } from './logger.js'
import { assertTaskId, type TaskStore } from './task-store.js'
import type { TaskEntry, TaskState } from './task-types.js'
import type { AskRequest } from '@sirus/contracts'

/** A task at one moment: what is saved, what a client should call it, and what it waits on. */
export interface TaskSnapshot {
  readonly entry: TaskEntry
  readonly state: TaskState
  readonly pending: AskRequest | undefined
}

export interface Live {
  readonly turnId: string
  readonly done: Promise<unknown>
}

type Listener = (snapshot: TaskSnapshot) => void

export function stateOf(entry: TaskEntry, live: boolean): TaskState {
  switch (entry.record.state) {
    case 'done':
      return 'completed'
    case 'failed':
      return 'failed'
    case 'cancelled':
      return 'cancelled'
    case 'waiting_input':
    case 'waiting_approval':
      return live ? 'input_required' : 'interrupted'
    default:
      return live ? 'working' : 'interrupted'
  }
}

/** Every task this process knows: its entry, whether its turn is running, who is watching. */
export interface TaskRegistry {
  snapshotOf(entry: TaskEntry): TaskSnapshot
  /** Remember a new version of the entry, save it, and tell the watchers. */
  put(entry: TaskEntry): TaskSnapshot
  cached(taskId: string): TaskEntry | undefined
  /** The entry from memory or disk; throws `validation` for an unknown task. */
  entryOf(taskId: string): Promise<TaskEntry>
  addLive(taskId: string, live: Live): void
  liveFor(taskId: string): Live | undefined
  /** Like `liveFor`, but throws `validation` when the task is not running. */
  requireLive(taskId: string): Live
  forget(taskId: string): void
  liveTasks(): readonly (readonly [string, Live])[]
  watch(taskId: string, listener: Listener): () => void
  /** Resolves when everything queued for disk has been written. */
  flush(taskId?: string): Promise<void>
}

interface WriteQueue {
  persist(entry: TaskEntry): void
  flush(taskId?: string): Promise<void>
}

/** Saves run one after another per task, so an old version never lands after a newer one. */
function createWriteQueue(store: TaskStore, logger: Logger): WriteQueue {
  let writes: ReadonlyMap<string, Promise<void>> = new Map()
  return {
    persist(entry) {
      const taskId = entry.record.taskId
      const next = (writes.get(taskId) ?? Promise.resolve())
        .then(() => store.save(entry))
        .catch((error: unknown) => {
          logger.error(`could not save ${taskId}: ${toSirusError(error).message}`)
        })
      writes = new Map([...writes, [taskId, next]])
    },
    async flush(taskId) {
      const queued = taskId === undefined ? [...writes.values()] : [writes.get(taskId)]
      await Promise.all(queued.map((write) => write ?? Promise.resolve()))
    },
  }
}

interface Watchers {
  watch(taskId: string, listener: Listener): () => void
  notify(taskId: string, snapshot: TaskSnapshot): void
}

function createWatchers(logger: Logger): Watchers {
  let listeners: ReadonlyMap<string, readonly Listener[]> = new Map()
  return {
    watch(taskId, listener) {
      listeners = new Map([...listeners, [taskId, [...(listeners.get(taskId) ?? []), listener]]])
      return () => {
        const rest = (listeners.get(taskId) ?? []).filter((entry) => entry !== listener)
        listeners = new Map([...listeners, [taskId, rest]])
      }
    },
    notify(taskId, snapshot) {
      for (const listener of listeners.get(taskId) ?? []) {
        try {
          listener(snapshot)
        } catch (error) {
          logger.error(`a task watcher failed: ${toSirusError(error).message}`)
        }
      }
    },
  }
}

export function createTaskRegistry(
  core: SirusCore,
  store: TaskStore,
  logger: Logger,
): TaskRegistry {
  let entries: ReadonlyMap<string, TaskEntry> = new Map()
  let live: ReadonlyMap<string, Live> = new Map()
  const queue = createWriteQueue(store, logger)
  const watchers = createWatchers(logger)

  const snapshotOf = (entry: TaskEntry): TaskSnapshot => {
    const running = live.get(entry.record.taskId)
    const asked = running === undefined ? undefined : core.pendingAsk(running.turnId)
    const pending = running === undefined ? undefined : (asked ?? entry.record.pending)
    return { entry, state: stateOf(entry, running !== undefined), pending }
  }

  return {
    snapshotOf,
    put(entry) {
      entries = new Map([...entries, [entry.record.taskId, entry]])
      queue.persist(entry)
      const snapshot = snapshotOf(entry)
      watchers.notify(entry.record.taskId, snapshot)
      return snapshot
    },
    cached: (taskId) => entries.get(taskId),
    async entryOf(taskId) {
      assertTaskId(taskId)
      const known = entries.get(taskId) ?? (await store.load(taskId))
      if (known === undefined) throw new SirusError('validation', `No task "${taskId}".`)
      if (!entries.has(taskId)) entries = new Map([...entries, [taskId, known]])
      return known
    },
    addLive(taskId, running) {
      live = new Map([...live, [taskId, running]])
    },
    liveFor: (taskId) => live.get(taskId),
    requireLive(taskId) {
      const running = live.get(taskId)
      if (running === undefined) {
        throw new SirusError('validation', `Task "${taskId}" is not running.`)
      }
      return running
    },
    forget(taskId) {
      live = new Map([...live].filter(([id]) => id !== taskId))
    },
    liveTasks: () => [...live],
    watch: (taskId, listener) => watchers.watch(taskId, listener),
    flush: (taskId) => queue.flush(taskId),
  }
}
