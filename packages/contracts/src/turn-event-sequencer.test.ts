import { describe, expect, it } from 'vitest'
import { createFixedClock } from './clock.js'
import { isSirusError } from './errors.js'
import { createEventSequencer } from './turn-event-sequencer.js'

const start = Date.parse('2026-12-09T10:00:00.000Z')

describe('createEventSequencer', () => {
  it('stamps payloads with turnId, gapless seq and clock time', () => {
    const stamp = createEventSequencer({ turnId: 'turn_1', clock: createFixedClock(start, 5) })
    const first = stamp({ type: 'turn.state', state: 'working' })
    const second = stamp({ type: 'progress.note', text: 'Reading example.com' })
    expect(first).toEqual({
      turnId: 'turn_1',
      seq: 0,
      ts: '2026-12-09T10:00:00.000Z',
      type: 'turn.state',
      state: 'working',
    })
    expect(second).toMatchObject({ seq: 1, ts: '2026-12-09T10:00:00.005Z' })
  })

  it('adds parentId for sub-turns', () => {
    const stamp = createEventSequencer({
      turnId: 'turn_2',
      parentId: 'turn_1',
      clock: createFixedClock(start),
    })
    expect(stamp({ type: 'turn.state', state: 'working' }).parentId).toBe('turn_1')
  })

  it('throws validation for an invalid payload and does not consume a seq', () => {
    const stamp = createEventSequencer({ turnId: 'turn_1', clock: createFixedClock(start) })
    let caught: unknown
    try {
      stamp({ type: 'progress.note', text: '' })
    } catch (error) {
      caught = error
    }
    expect(isSirusError(caught) && caught.code === 'validation').toBe(true)
    expect(stamp({ type: 'turn.state', state: 'working' }).seq).toBe(0)
  })
})
