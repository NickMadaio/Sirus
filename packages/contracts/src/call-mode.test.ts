import { describe, expect, it } from 'vitest'
import { CALL_MODES, CallModeSchema, lowerCallMode, meetsCallMode } from './call-mode.js'

describe('CallModeSchema', () => {
  it('orders the call modes from most to least capable', () => {
    expect(CALL_MODES).toEqual(['native', 'json', 'text', 'chatOnly'])
    expect(CallModeSchema.safeParse('xml').success).toBe(false)
  })
})

describe('lowerCallMode', () => {
  it.each([
    ['native', 'json'],
    ['json', 'text'],
    ['text', 'chatOnly'],
  ] as const)('drops %s to %s', (mode, lower) => {
    expect(lowerCallMode(mode)).toBe(lower)
  })

  it('has nothing below chatOnly', () => {
    expect(lowerCallMode('chatOnly')).toBeUndefined()
  })
})

describe('meetsCallMode', () => {
  it.each([
    ['native', 'json', true],
    ['json', 'json', true],
    ['text', 'json', false],
    ['chatOnly', 'text', false],
    ['chatOnly', 'chatOnly', true],
  ] as const)('%s meets minimum %s: %s', (mode, minimum, expected) => {
    expect(meetsCallMode(mode, minimum)).toBe(expected)
  })
})
