import { isRunning, type TurnView } from '../state/turn-view.js'

/** Nothing has come back yet: no plan, no tool, no note, no answer. */
export function isWaiting(turn: TurnView): boolean {
  return (
    isRunning(turn) &&
    turn.pending === null &&
    turn.plan === null &&
    turn.timeline.length === 0 &&
    turn.answer === null &&
    turn.draft === ''
  )
}
