import type { PullInfo } from '@sirus/app-api'
import { isSirusError, type PullProgress } from '@sirus/contracts'
import { HttpError } from './errors.js'

/** The model download behind the routes: one at a time, progress for every watcher. */
export interface PullService {
  info(): PullInfo
  /** Start a download. 409 while another runs. Returns at once; progress goes to `subscribe`. */
  start(model: string): PullInfo
  subscribe(listener: (info: PullInfo) => void): () => void
  /** Stop a running download. */
  close(): void
}

export interface PullSource {
  pullModel(name: string, signal?: AbortSignal): AsyncIterable<PullProgress>
}

/** Frames are sent at most this often while bytes arrive; the first and the last always go. */
const FRAME_INTERVAL_MS = 250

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

export function createPullService(source: PullSource, now: () => number = Date.now): PullService {
  let current: PullInfo = { status: 'idle' }
  let listeners: readonly ((info: PullInfo) => void)[] = []
  let controller: AbortController | undefined
  let lastSent = Number.NEGATIVE_INFINITY

  const publish = (info: PullInfo, force: boolean): void => {
    current = info
    if (!force && now() - lastSent < FRAME_INTERVAL_MS) return
    lastSent = now()
    for (const listener of listeners) listener(info)
  }

  async function run(model: string, signal: AbortSignal): Promise<void> {
    try {
      for await (const step of source.pullModel(model, signal)) {
        publish(withProgress(model, step), step.status === 'success')
      }
      publish({ status: 'done', model }, true)
    } catch (error) {
      if (signal.aborted) publish({ status: 'idle' }, true)
      else publish({ status: 'error', model, error: pullFailure(error) }, true)
    } finally {
      controller = undefined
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
    close() {
      controller?.abort()
    },
  }
}
