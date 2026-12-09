/** A source of time. Inject one so tests are deterministic. */
export interface Clock {
  /** Milliseconds since the Unix epoch. */
  now(): number
}

export const systemClock: Clock = { now: () => Date.now() }

/** A test clock that starts at `start` and advances `stepMs` after each read. */
export function createFixedClock(start: number, stepMs = 0): Clock {
  let reads = 0
  return {
    now: () => {
      const value = start + reads * stepMs
      reads += 1
      return value
    },
  }
}

export function toIsoTimestamp(epochMs: number): string {
  return new Date(epochMs).toISOString()
}
