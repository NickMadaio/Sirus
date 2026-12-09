import type { ModelRef, TurnCommand, TurnEvent, TurnState } from '@sirus/contracts'
import type { VerdictReader } from './pending-asks.js'

/** A turn that is running now. */
export interface ActiveTurn {
  readonly turnId: string
  readonly sessionId: string
  readonly model: ModelRef
  readonly controller: AbortController
  readonly reader: VerdictReader
  readonly state: TurnState
  /** Commands waiting for the next step boundary (steering messages). */
  readonly inbox: readonly TurnCommand[]
}

/** The running turns, by turn id. Immutable: every change returns a new registry. */
export interface ActiveTurns {
  add(turn: ActiveTurn): void
  remove(turnId: string): void
  get(turnId: string): ActiveTurn | undefined
  bySession(sessionId: string): ActiveTurn | undefined
  /** How many turns are running. */
  count(): number
  /** Take the queued commands, leaving none. */
  drain(turnId: string): readonly TurnCommand[]
  enqueue(turnId: string, command: TurnCommand): void
  /** Change the model a running turn is on (the router picks it after the turn is registered). */
  setModel(turnId: string, model: ModelRef, reader: VerdictReader): void
  observe(turnId: string, event: TurnEvent): void
}

export function createActiveTurns(): ActiveTurns {
  let turns: ReadonlyMap<string, ActiveTurn> = new Map()
  const replace = (turnId: string, change: (turn: ActiveTurn) => ActiveTurn): void => {
    const turn = turns.get(turnId)
    if (turn !== undefined) turns = new Map([...turns, [turnId, change(turn)]])
  }
  return {
    add: (turn) => {
      turns = new Map([...turns, [turn.turnId, turn]])
    },
    remove: (turnId) => {
      turns = new Map([...turns].filter(([id]) => id !== turnId))
    },
    get: (turnId) => turns.get(turnId),
    count: () => turns.size,
    bySession: (sessionId) => [...turns.values()].find((turn) => turn.sessionId === sessionId),
    drain(turnId) {
      const queued = turns.get(turnId)?.inbox ?? []
      replace(turnId, (turn) => ({ ...turn, inbox: [] }))
      return queued
    },
    enqueue: (turnId, command) => {
      replace(turnId, (turn) => ({ ...turn, inbox: [...turn.inbox, command] }))
    },
    setModel: (turnId, model, reader) => {
      replace(turnId, (turn) => ({ ...turn, model, reader }))
    },
    observe: (turnId, event) => {
      if (event.type === 'turn.state') replace(turnId, (turn) => ({ ...turn, state: event.state }))
    },
  }
}
