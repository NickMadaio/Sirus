/** Hooks for Ctrl+C. The first call to a handler cancels; a second one exits. */
export interface Interrupts {
  subscribe(handler: () => void): () => void
}

export type InterruptAction = 'cancel-turn' | 'hint' | 'exit'

export interface InterruptGuard {
  /** Start a turn: its signal aborts on the first Ctrl+C. Forgets earlier presses. */
  beginTurn(): AbortSignal
  endTurn(): void
  /** A new prompt is waiting: forget earlier presses, so the first one only hints. */
  beginPrompt(): void
  /** Aborts when the user asked to exit. */
  readonly exitSignal: AbortSignal
  readonly exitRequested: boolean
  /** Handle one Ctrl+C. */
  interrupt(): InterruptAction
}

/**
 * The Ctrl+C rules. While a turn runs, the first press cancels it and the
 * second exits. At the prompt, the first press only explains and the second
 * exits. Starting a new turn forgets earlier presses.
 */
export function createInterruptGuard(): InterruptGuard {
  const exit = new AbortController()
  let turn: AbortController | undefined
  let armed = false

  const requestExit = (): InterruptAction => {
    exit.abort()
    turn?.abort()
    return 'exit'
  }

  return {
    exitSignal: exit.signal,
    get exitRequested() {
      return exit.signal.aborted
    },
    beginTurn() {
      armed = false
      turn = new AbortController()
      return turn.signal
    },
    endTurn() {
      turn = undefined
    },
    beginPrompt() {
      armed = false
    },
    interrupt() {
      if (turn !== undefined && !turn.signal.aborted) {
        turn.abort()
        armed = true
        return 'cancel-turn'
      }
      if (turn !== undefined || armed) return requestExit()
      armed = true
      return 'hint'
    },
  }
}
