import type { TurnEventPayload } from '@sirus/contracts'

/**
 * A way for something running inside a turn (a tool that asks the user itself, or the setup of
 * the turn) to put events into the turn's stream. Events wait until the turn's pump attaches
 * its sink (after the turn has opened), and are dropped once it closes the channel.
 */
export interface SideChannel {
  emit(payload: TurnEventPayload): void
  attach(sink: (payload: TurnEventPayload) => void): void
  /** Stop delivering: a tool that lingers past the end of its turn cannot add events. */
  close(): void
}

export function createSideChannel(): SideChannel {
  let sink: ((payload: TurnEventPayload) => void) | undefined
  let waiting: readonly TurnEventPayload[] = []
  let closed = false
  return {
    emit: (payload) => {
      if (closed) return
      if (sink === undefined) waiting = [...waiting, payload]
      else sink(payload)
    },
    attach(next) {
      if (closed) return
      sink = next
      const early = waiting
      waiting = []
      for (const payload of early) next(payload)
    },
    close() {
      closed = true
      sink = undefined
      waiting = []
    },
  }
}
