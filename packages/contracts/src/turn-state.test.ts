import { describe, expect, it } from 'vitest'
import { TURN_STATES, TurnStateSchema, isTerminalTurnState } from './turn-state.js'

describe('TurnStateSchema', () => {
  it('lists the seven turn states in lifecycle order', () => {
    expect(TURN_STATES).toEqual([
      'working',
      'waiting_input',
      'waiting_approval',
      'paused',
      'done',
      'failed',
      'cancelled',
    ])
  })

  it.each(TURN_STATES)('accepts %s', (state) => {
    expect(TurnStateSchema.parse(state)).toBe(state)
  })

  it.each(['', 'WORKING', 'running', 42, null, undefined])('rejects %s', (value) => {
    expect(TurnStateSchema.safeParse(value).success).toBe(false)
  })
})

describe('isTerminalTurnState', () => {
  it.each(['done', 'failed', 'cancelled'] as const)('treats %s as terminal', (state) => {
    expect(isTerminalTurnState(state)).toBe(true)
  })

  it.each(['working', 'waiting_input', 'waiting_approval', 'paused'] as const)(
    'treats %s as active',
    (state) => {
      expect(isTerminalTurnState(state)).toBe(false)
    },
  )
})
