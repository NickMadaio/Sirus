import type { TurnEventOf } from '@sirus/contracts'

/** Runs `run` once, soon (at the next frame); the returned function cancels it. */
export type Scheduler = (run: () => void) => () => void

const FALLBACK_MS = 16

export const frameScheduler: Scheduler = (run) => {
  if (typeof requestAnimationFrame === 'function') {
    const id = requestAnimationFrame(run)
    return () => {
      cancelAnimationFrame(id)
    }
  }
  const timer = setTimeout(run, FALLBACK_MS)
  return () => {
    clearTimeout(timer)
  }
}

type Delta = TurnEventOf<'answer.delta'>

/**
 * Two deltas as one, so a burst of them costs one render. The text is both, unless the later one
 * restarts the draft; the position is the later one's, so replays of either are still ignored.
 */
export function mergeDeltas(earlier: Delta, later: Delta): Delta {
  const text = later.reset === true ? later.text : earlier.text + later.text
  return { ...later, text, ...(earlier.reset === true ? { reset: true as const } : {}) }
}
