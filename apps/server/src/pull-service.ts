import type { PullInfo } from '@sirus/app-api'
import { isSirusError, type PullProgress } from '@sirus/contracts'
import { HttpError } from './errors.js'

/** The model download behind the routes: one at a time, progress for every watcher. */
export interface PullService {
  info(): PullInfo
  /** Start a download. 409 while another runs. Returns at once; progress goes to `subscribe`. */
  start(model: string): PullInfo
  subscribe(listener: (info: PullInfo) => void): () => void
  /** Stop the running download and go idle. Harmless when none runs. */
  cancel(): PullInfo
  /** Stop a running download (the server is closing). */
  close(): void
}

export interface PullServiceOptions {
  /** Free bytes where downloads land; `undefined` when it cannot be told (the check is skipped). */
  readonly freeDiskBytes?: () => Promise<number | undefined>
}

export interface PullSource {
  pullModel(name: string, signal?: AbortSignal): AsyncIterable<PullProgress>
}

/** Frames are sent at most this often while bytes arrive; the first and the last always go. */
const FRAME_INTERVAL_MS = 250
/** A download must leave this much of the disk free. */
const DISK_SPARE_BYTES = 2 * 1024 ** 3

/** The download would not leave enough room on the disk. */
class DiskSpaceError extends Error {}

const gb = (bytes: number): string => `${(bytes / 1024 ** 3).toFixed(1)} GB`

/** Plain words for a failed download. */
export function pullFailure(error: unknown): string {
  if (isSirusError(error) && error.code === 'provider_unreachable') {
    return 'SIRUS could not reach the model runtime. Check that Ollama is open, then try again.'
  }
  if (isSirusError(error) && error.code === 'model_not_found') {
    return 'The runtime has no model with that name. Check the spelling of the name and the tag.'
  }
  if (isSirusError(error) && error.code === 'unsupported') return error.message
  return 'The download stopped before it finished. Try again.'
}

function withProgress(model: string, step: PullProgress): PullInfo {
  return {
    status: 'pulling',
    model,
    step: step.status,
    ...(step.completedBytes === undefined ? {} : { completedBytes: step.completedBytes }),
    ...(step.totalBytes === undefined ? {} : { totalBytes: step.totalBytes }),
  }
}

export function createPullService(
  source: PullSource,
  now: () => number = Date.now,
  options: PullServiceOptions = {},
): PullService {
  let current: PullInfo = { status: 'idle' }
  let listeners: readonly ((info: PullInfo) => void)[] = []
  let controller: AbortController | undefined
  let lastSent = Number.NEGATIVE_INFINITY

  const publish = (info: PullInfo, force: boolean): void => {
    current = info
    if (!force && now() - lastSent < FRAME_INTERVAL_MS) return
    lastSent = now()
    for (const listener of listeners) {
      // One dead writer (a closed event stream) must not stop the download or its other watchers.
      try {
        listener(info)
      } catch {
        // ignored: the connection cleans itself up when it closes
      }
    }
  }

  /** Throws when the next piece, as big as `bytes`, would leave less than the spare on the disk. */
  async function checkDisk(bytes: number, note: { told: boolean }): Promise<void> {
    const free = await options.freeDiskBytes?.().catch(() => undefined)
    if (free === undefined) {
      note.told = true
      return
    }
    if (bytes > free - DISK_SPARE_BYTES) {
      throw new DiskSpaceError(
        `Not enough disk space: this download needs about ${gb(bytes)} and ${gb(free)} is free. SIRUS keeps ${gb(DISK_SPARE_BYTES)} spare, so free some space and try again.`,
      )
    }
  }

  async function run(model: string, signal: AbortSignal): Promise<void> {
    const mine = (): boolean => controller?.signal === signal
    const note = { told: false }
    let checked = 0
    try {
      for await (const step of source.pullModel(model, signal)) {
        const total = step.totalBytes ?? 0
        if (total > checked) {
          checked = total
          await checkDisk(total, note)
        }
        const info = withProgress(model, step)
        const noted = note.told ? { ...info, note: 'Free disk space was not checked.' } : info
        if (mine()) publish(noted, step.status === 'success')
      }
      if (mine()) publish({ status: 'done', model }, true)
    } catch (error) {
      if (!mine()) return
      if (error instanceof DiskSpaceError) {
        controller?.abort()
        publish({ status: 'error', model, error: error.message }, true)
      } else if (signal.aborted) publish({ status: 'idle' }, true)
      else publish({ status: 'error', model, error: pullFailure(error) }, true)
    } finally {
      if (mine()) controller = undefined
    }
  }

  return {
    info: () => current,
    start(model) {
      if (current.status === 'pulling') {
        throw new HttpError(409, 'pull_busy', `Already downloading ${current.model ?? 'a model'}.`)
      }
      controller = new AbortController()
      lastSent = Number.NEGATIVE_INFINITY
      publish({ status: 'pulling', model, step: 'starting' }, true)
      void run(model, controller.signal)
      return current
    },
    subscribe(listener) {
      listeners = [...listeners, listener]
      return () => {
        listeners = listeners.filter((entry) => entry !== listener)
      }
    },
    cancel() {
      if (current.status !== 'pulling') return current
      controller?.abort()
      controller = undefined
      publish({ status: 'idle' }, true)
      return current
    },
    close() {
      controller?.abort()
    },
  }
}
