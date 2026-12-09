import type { TurnEventPayload } from '@sirus/contracts'

/**
 * A way for something running inside a turn (a tool that asks the user itself) to put events
 * into the turn's stream. The turn's pump attaches the sink; until then events are dropped.
 */
export interface SideChannel {
  emit(payload: TurnEventPayload): void
  attach(sink: (payload: TurnEventPayload) => void): void
}

export function createSideChannel(): SideChannel {
  let sink: ((payload: TurnEventPayload) => void) | undefined
  return {
    emit: (payload) => sink?.(payload),
    attach(next) {
      sink = next
    },
  }
}
