import { SirusError } from '@sirus/contracts'
import type { HelperClient } from '@sirus/computer'
import { HELPER_MISSING_MESSAGE } from './helper-discovery.js'

export interface LazyHelperDeps {
  /** Where the helper is, or undefined when it is not installed. Called at each start. */
  readonly locate: () => string | undefined
  /** Start the helper at `path` and return its client. The only place a process is spawned. */
  readonly connect: (path: string) => HelperClient
}

export interface LazyHelper extends HelperClient {
  /** Whether a helper process has been started and is still up. */
  readonly running: boolean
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

  function ensure(): HelperClient {
    if (shutDown) throw new SirusError('tool_failed', 'The SIRUS helper was shut down.')
    if (current !== undefined && !current.closed) return current
    const path = deps.locate()
    if (path === undefined) throw new SirusError('unsupported', HELPER_MISSING_MESSAGE)
    if (starts >= MAX_STARTS) {
      throw new SirusError('tool_failed', 'The SIRUS helper keeps stopping, so SIRUS gave up.')
    }
    starts += 1
    current = deps.connect(path)
    return current
  }

  return {
    async call(method, params, options) {
      const client = ensure()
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
    close() {
      shutDown = true
      current?.close()
      current = undefined
    },
  }
}
