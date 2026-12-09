import { SirusError } from '@sirus/contracts'

/** Reads lines from the user, one at a time. Resolves `undefined` at the end of input. */
export interface LineReader {
  read(signal?: AbortSignal): Promise<string | undefined>
  close(): void
}

interface Waiter {
  readonly resolve: (line: string | undefined) => void
}

/**
 * A line queue fed by `push` and `end`. Lines that arrive before anyone reads
 * are kept, so a piped stdin never loses input.
 */
export interface LineQueue extends LineReader {
  push(line: string): void
  end(): void
}

export function createLineQueue(): LineQueue {
  let buffered: readonly string[] = []
  let ended = false
  let waiters: readonly Waiter[] = []

  const settle = (waiter: Waiter, line: string | undefined): void => {
    waiters = waiters.filter((entry) => entry !== waiter)
    waiter.resolve(line)
  }

  return {
    push(line) {
      const waiter = waiters[0]
      if (waiter === undefined) buffered = [...buffered, line]
      else settle(waiter, line)
    },
    end() {
      ended = true
      for (const waiter of waiters) settle(waiter, undefined)
    },
    close() {
      this.end()
    },
    read(signal) {
      if (signal?.aborted === true) return Promise.reject(new SirusError('cancelled', 'Cancelled'))
      const [next, ...rest] = buffered
      if (next !== undefined) {
        buffered = rest
        return Promise.resolve(next)
      }
      if (ended) return Promise.resolve(undefined)
      return new Promise((resolve, reject) => {
        const waiter: Waiter = { resolve }
        waiters = [...waiters, waiter]
        signal?.addEventListener(
          'abort',
          () => {
            waiters = waiters.filter((entry) => entry !== waiter)
            reject(new SirusError('cancelled', 'Cancelled'))
          },
          { once: true },
        )
      })
    },
  }
}
