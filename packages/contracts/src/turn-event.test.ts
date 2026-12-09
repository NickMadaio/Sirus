import { describe, expect, it } from 'vitest'
import { TurnEventSchema } from './turn-event.js'

const valid = {
  turnId: 'turn_1',
  seq: 0,
  ts: '2026-12-09T10:00:00.000Z',
  type: 'turn.started',
}

describe('TurnEventSchema', () => {
  it('accepts a minimal event without parentId', () => {
    expect(TurnEventSchema.parse(valid)).toEqual(valid)
  })

  it('accepts an event with parentId', () => {
    const event = { ...valid, parentId: 'turn_0' }
    expect(TurnEventSchema.parse(event)).toEqual(event)
  })

  it.each([
    ['empty turnId', { turnId: '' }],
    ['negative seq', { seq: -1 }],
    ['fractional seq', { seq: 1.5 }],
    ['non-ISO ts', { ts: 'yesterday' }],
    ['empty type', { type: '' }],
    ['empty parentId', { parentId: '' }],
    ['unknown key', { extra: true }],
  ])('rejects %s', (_label, patch) => {
    expect(TurnEventSchema.safeParse({ ...valid, ...patch }).success).toBe(false)
  })

  it.each(['turnId', 'seq', 'ts', 'type'] as const)('requires %s', (key) => {
    const rest = Object.fromEntries(Object.entries(valid).filter(([name]) => name !== key))
    expect(TurnEventSchema.safeParse(rest).success).toBe(false)
  })
})
