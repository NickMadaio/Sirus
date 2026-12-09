import { describe, expect, it } from 'vitest'
import { canCollapse, workedLabel } from './worked-label.js'

describe('workedLabel', () => {
  it('joins the duration and the step count', () => {
    expect(workedLabel(14_000, 5)).toBe('Worked for 14 s · 5 steps')
    expect(workedLabel(63_000, 2)).toBe('Worked for 1 m 3 s · 2 steps')
  })
  it('uses the singular for one step and drops the count for none', () => {
    expect(workedLabel(900, 1)).toBe('Worked for 900 ms · 1 step')
    expect(workedLabel(5_000, 0)).toBe('Worked for 5.0 s')
  })
})

describe('canCollapse', () => {
  it('collapses only finished, successful turns with stats', () => {
    expect(canCollapse({ state: 'done', hasStats: true, hasError: false })).toBe(true)
    expect(canCollapse({ state: 'done', hasStats: false, hasError: false })).toBe(false)
    expect(canCollapse({ state: 'done', hasStats: true, hasError: true })).toBe(false)
    for (const state of [
      'working',
      'waiting_input',
      'waiting_approval',
      'paused',
      'failed',
      'cancelled',
    ] as const) {
      expect(canCollapse({ state, hasStats: true, hasError: false })).toBe(false)
    }
  })
})
