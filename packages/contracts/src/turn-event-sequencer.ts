import { toIsoTimestamp, type Clock } from './clock.js'
import { parseContract } from './parse.js'
import { TurnEventSchema, type TurnEvent, type TurnEventPayload } from './turn-event.js'

export interface EventSequencerOptions {
  readonly turnId: string
  readonly parentId?: string
  readonly clock: Clock
  /** First seq to hand out; a resumed turn continues from its last seq + 1. */
  readonly startSeq?: number
}

/** Turns a payload into a full, validated event. */
export type EventStamper = (payload: TurnEventPayload) => TurnEvent

/**
 * Stamp payloads with the turn's envelope: gapless `seq`, clock time and
 * `parentId`. Each event is validated; an invalid payload throws `validation`
 * and does not use up a seq.
 */
export function createEventSequencer(options: EventSequencerOptions): EventStamper {
  const { turnId, parentId, clock } = options
  let seq = options.startSeq ?? 0
  return (payload) => {
    const ts = toIsoTimestamp(clock.now())
    const envelope = parentId === undefined ? { turnId, seq, ts } : { turnId, seq, ts, parentId }
    const event = parseContract(
      TurnEventSchema,
      { ...payload, ...envelope },
      `${payload.type} event`,
    )
    seq += 1
    return event
  }
}
