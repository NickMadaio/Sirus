import { SirusError, toSirusError, type TurnEnding } from '@sirus/contracts'
import { countByName } from './notes.js'
import type { LoopState, TurnStats } from './context.js'

/** How a turn ended, before it becomes `error`, `final` and the terminal `turn.state`. */
export interface Outcome {
  readonly ending: TurnEnding
  readonly summary: string
  readonly error?: SirusError
}

const doneSoFar = (ran: readonly string[]): string => {
  if (ran.length === 0) return 'Nothing was done yet.'
  const list = countByName(ran).map(([name, count]) =>
    count > 1 ? `${name} x${String(count)}` : name,
  )
  return `Done so far: ${list.join(', ')}.`
}

export const answered = (answer: string): Outcome => ({ ending: 'answered', summary: answer })

export function stepCapped(state: LoopState, stepCap: number): Outcome {
  const message = `Stopped after ${String(stepCap)} steps, the limit for this turn.`
  return {
    ending: 'step_cap',
    summary: `${message} I did not finish. ${doneSoFar(state.ran)}`,
    error: new SirusError('step_cap', message),
  }
}

export function loopDetected(state: LoopState, name: string): Outcome {
  const message = `Stopped because the same call to ${name} with the same arguments was made three times.`
  return {
    ending: 'loop_detected',
    summary: `${message} I did not finish. ${doneSoFar(state.ran)}`,
    error: new SirusError('loop_detected', message),
  }
}

export function failed(state: LoopState, error: SirusError): Outcome {
  return {
    ending: 'failed',
    summary: `I could not finish: ${error.message} ${doneSoFar(state.ran)}`,
    error,
  }
}

export function cancelled(state: LoopState, reason?: string): Outcome {
  const why = reason === undefined || reason === '' ? '' : ` (${reason})`
  return { ending: 'cancelled', summary: `Cancelled${why}. ${doneSoFar(state.ran)}` }
}

/** Turn anything thrown into an outcome: abort and `cancelled` mean cancelled, the rest failed. */
export function outcomeFromError(error: unknown, state: LoopState): Outcome {
  const sirus = toSirusError(error)
  return sirus.code === 'cancelled' ? cancelled(state) : failed(state, sirus)
}

/** One line of numbers for the terminal `turn.state` reason. */
export function statsLine(stats: TurnStats, durationMs: number): string {
  const tokens = stats.promptTokens + stats.evalTokens
  return [
    `${String(stats.steps)} steps`,
    `${String(stats.toolCalls)} tool calls`,
    `${String(stats.repairs)} repairs`,
    `${String(tokens)} tokens`,
    `${String(durationMs)} ms`,
  ].join(', ')
}
