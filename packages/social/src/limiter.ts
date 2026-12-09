import type { SocialClock } from './types.js'

export interface SourceLimiter {
  /** Run `task` one at a time, starting at least `minIntervalMs` after the previous start. */
  run<T>(task: () => Promise<T>, signal?: AbortSignal): Promise<T>
}

/** Each source's pace, from its published limits (R2 §5), kept well under them. */
export const SOURCE_INTERVALS_MS = {
  /** Algolia allows about 10,000 requests an hour per IP; we stay near 1 a second. */
  hn: 1000,
  /** Unauthenticated Reddit is throttled hard; about 1 request every 2 seconds, as the MCP servers do. */
  reddit: 2000,
  youtube: 1000,
  x: 1000,
} as const

export function createSourceLimiter(minIntervalMs: number, clock: SocialClock): SourceLimiter {
  let tail: Promise<unknown> = Promise.resolve()
  let lastStart: number | undefined

  async function turn<T>(task: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    signal?.throwIfAborted()
    if (lastStart !== undefined) {
      const wait = lastStart + minIntervalMs - clock.now()
      if (wait > 0) await clock.sleep(wait, signal)
    }
    lastStart = clock.now()
    return task()
  }

  return {
    run(task, signal) {
      const next = tail.then(() => turn(task, signal))
      tail = next.catch(() => undefined)
      return next
    },
  }
}

export interface RequestBudget {
  /** Spend one request; false when the per-query cap is reached. */
  take(): boolean
  used(): number
}

export function createBudget(max: number): RequestBudget {
  let spent = 0
  return {
    take() {
      if (spent >= max) return false
      spent += 1
      return true
    },
    used: () => spent,
  }
}
