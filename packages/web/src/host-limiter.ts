import { systemWebClock, type WebClock } from './types.js'

export interface HostLimiterOptions {
  /** Minimum time between the starts of two requests to one host. Default 1000 ms (1 request per second). */
  readonly minIntervalMs?: number
  readonly clock?: WebClock
}

export interface HostLimiter {
  /** Run `task` for `host`: one at a time per host, spaced by the minimum interval. */
  run<T>(host: string, task: () => Promise<T>, signal?: AbortSignal): Promise<T>
}

/** A per-host rate limiter. Different hosts run in parallel; one host never has two requests in flight. */
export function createHostLimiter(options: HostLimiterOptions = {}): HostLimiter {
  const interval = options.minIntervalMs ?? 1000
  const clock = options.clock ?? systemWebClock
  const tails = new Map<string, Promise<unknown>>()
  const lastStart = new Map<string, number>()

  async function turn<T>(host: string, task: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    const last = lastStart.get(host)
    if (last !== undefined) {
      const wait = last + interval - clock.now()
      if (wait > 0) await clock.sleep(wait, signal)
    }
    lastStart.set(host, clock.now())
    return task()
  }

  return {
    run(host, task, signal) {
      const previous = tails.get(host) ?? Promise.resolve()
      const next = previous.then(() => turn(host, task, signal))
      tails.set(
        host,
        next.catch(() => undefined),
      )
      return next
    },
  }
}
