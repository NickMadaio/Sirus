import { describe, expect, it } from 'vitest'
import { replayTurnEvents } from './replay.js'
import { record, turnRecords } from './test-support.js'

describe('replayTurnEvents', () => {
  it('returns events in seq order, ignoring other kinds', () => {
    const records = turnRecords('t1')
    const [a, b, c] = records
    const shuffled = [c, record('t1'), a, b].flatMap((r) => (r === undefined ? [] : [r]))
    const events = replayTurnEvents(shuffled)
    expect(events.map((e) => e.seq)).toEqual([0, 1, 2])
    expect(events.map((e) => e.type)).toEqual(['turn.started', 'final', 'turn.state'])
  })

  it('rejects a stream that breaks the turn rules', () => {
    const records = turnRecords('t1').slice(0, 2)
    expect(() => replayTurnEvents(records)).toThrow(/valid turn/)
  })

  it('replays an incomplete turn when validation is off', () => {
    const events = replayTurnEvents(turnRecords('t1').slice(0, 1), { validate: false })
    expect(events).toHaveLength(1)
  })

  it('rejects an event record that is not a TurnEvent', () => {
    const bad = { ...record('t1', { type: 'nope' }), kind: 'event' as const }
    expect(() => replayTurnEvents([bad])).toThrow(/not a valid TurnEvent/)
  })
})
