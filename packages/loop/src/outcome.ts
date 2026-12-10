import { SirusError, toSirusError, type TurnEnding } from '@sirus/contracts'
import { countByName } from './notes.js'
import type { LoopState } from './context.js'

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

/** Which model the turn ran on and the window it asked for: what a context error is about. */
export interface ModelWindow {
  readonly model: string
  readonly numCtx: number
  /** There was no earlier chat: the prompt was the instructions, the tools and one message. */
  readonly firstMessage: boolean
}

const thousands = (n: number): string => n.toLocaleString('en-US')

/**
 * The runtime's "prompt is longer than the context" in plain words: which model, how much
 * window, and what to do. It never says the chat is too long unless there was a chat.
 */
function plainContextError(error: SirusError, window: ModelWindow): SirusError {
  const what = window.firstMessage
    ? 'the instructions, the tools and your message'
    : 'the instructions, the tools and this chat'
  const message =
    `${window.model} could not take this request: its context is ${thousands(window.numCtx)} tokens, ` +
    `and ${what} do not fit in that. Pick a model with a longer context, or get one from ` +
    'Suggested models in Settings › Models.'
  return new SirusError('context_overflow', message, {
    details: { ...(error.details ?? {}), ...window, runtimeSaid: error.message },
  })
}

/** Turn anything thrown into an outcome: abort and `cancelled` mean cancelled, the rest failed. */
export function outcomeFromError(error: unknown, state: LoopState, window?: ModelWindow): Outcome {
  const sirus = toSirusError(error)
  if (sirus.code === 'cancelled') return cancelled(state)
  const overflow = sirus.code === 'context_overflow' && window !== undefined
  return failed(state, overflow ? plainContextError(sirus, window) : sirus)
}

const PARTIAL_CHARS = 200

/**
 * The reply stopped because the context window filled up. It is not an answer and
 * not a call, so the turn ends here, honestly, with a note of what was cut off.
 */
export function contextFilled(state: LoopState, partial: string, numCtx: number): Outcome {
  const text = partial.trim()
  const shown = text.length > PARTIAL_CHARS ? `${text.slice(0, PARTIAL_CHARS)}…` : text
  const note = text === '' ? 'The reply was empty.' : `The cut-off reply began: "${shown}"`
  const message = `The context window (${String(numCtx)} tokens) filled up, so the model's reply was cut off and I did not use it. ${note}`
  return {
    ending: 'failed',
    summary: `I could not finish: ${message} ${doneSoFar(state.ran)}`,
    error: new SirusError('context_overflow', message, {
      details: { numCtx, partialChars: text.length },
    }),
  }
}
