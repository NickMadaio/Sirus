import { SirusError } from '@sirus/contracts'
import type { HelperClient } from '@sirus/computer'

export interface LazyHelperDeps {
  /** The helper's path, vetted; rejects with the reason when there is none. Called at each start. */
  readonly locate: () => Promise<string>
  /** Start the helper at `path` and return its client. The only place a process is spawned. */
  readonly connect: (path: string) => HelperClient
}

export interface LazyHelper extends HelperClient {
  /** Whether a helper process has been started and is still up. */
  readonly running: boolean
  /**
   * Stop the running helper (after a start in flight finishes) so the next call starts a new
   * one. Unlike `close`, the helper stays usable.
   */
  restart(): Promise<void>
}

/** One start, plus one more after a crash; a successful call earns the respawn back. */
const MAX_STARTS = 2

/**
 * A helper client that starts nothing until the first call. A crash is not retried inside the
 * call that hit it (an action may already have happened); the next call starts a fresh helper,
 * once. After `close` every call fails.
 */
export function createLazyHelper(deps: LazyHelperDeps): LazyHelper {
  let current: HelperClient | undefined
  let starts = 0
  let shutDown = false

  /** Concurrent first calls share one start. */
  let starting: Promise<HelperClient> | undefined

  async function start(): Promise<HelperClient> {
    const path = await deps.locate()
    if (shutDown) throw new SirusError('tool_failed', 'The SIRUS helper was shut down.')
    starts += 1
    current = deps.connect(path)
    return current
  }

  async function ensure(): Promise<HelperClient> {
    if (shutDown) throw new SirusError('tool_failed', 'The SIRUS helper was shut down.')
    if (current !== undefined && !current.closed) return current
    if (starts >= MAX_STARTS) {
      throw new SirusError('tool_failed', 'The SIRUS helper keeps stopping, so SIRUS gave up.')
    }
    starting ??= start().finally(() => {
      starting = undefined
    })
    return starting
  }

  return {
    async call(method, params, options) {
      const client = await ensure()
      const result = await client.call(method, params, options)
      starts = 1
      return result
    },
    get closed() {
      return shutDown
    },
    get running() {
      return current !== undefined && !current.closed
    },
    async restart() {
      if (starting !== undefined) await starting.catch(() => undefined)
      if (shutDown) return
      current?.close()
      current = undefined
      starts = 0
    },
    close() {
      shutDown = true
      current?.close()
      current = undefined
    },
  }
}
