import { z } from 'zod'

/** Every state a turn can be in, in lifecycle order. */
export const TURN_STATES = [
  'working',
  'waiting_input',
  'waiting_approval',
  'paused',
  'done',
  'failed',
  'cancelled',
] as const

export const TurnStateSchema = z.enum(TURN_STATES)

export type TurnState = z.infer<typeof TurnStateSchema>

const TERMINAL_STATES: ReadonlySet<TurnState> = new Set(['done', 'failed', 'cancelled'])

/** A terminal turn never changes state again. */
export function isTerminalTurnState(state: TurnState): boolean {
  return TERMINAL_STATES.has(state)
}
