import type { TurnEvent } from '@sirus/contracts'
import { reduceTurn } from './reduce-turn.js'
import type { TurnView } from './turn-view.js'

/** The turns of one session, oldest first. */
export type Thread = readonly TurnView[]

/** Sub-turns (delegated work) show up as subtask cards, not as turns of their own. */
function belongsToThread(event: TurnEvent): boolean {
  return event.parentId === undefined
}

/** Apply one event to a thread, starting a new turn on `turn.started`. */
export function applyToThread(thread: Thread, event: TurnEvent): Thread {
  if (!belongsToThread(event)) return thread
  const index = thread.findIndex((turn) => turn.turnId === event.turnId)
  if (index === -1) {
    const opened = reduceTurn(null, event)
    return opened === null ? thread : [...thread, opened]
  }
  return thread.map((turn, i) => {
    if (i !== index) return turn
    return reduceTurn(turn, event) ?? turn
  })
}

/** Rebuild a thread from a saved session's events. */
export function replayThread(events: readonly TurnEvent[]): Thread {
  return events.reduce<Thread>(applyToThread, [])
}

export function latestTurn(thread: Thread | undefined): TurnView | null {
  return thread?.at(-1) ?? null
}
