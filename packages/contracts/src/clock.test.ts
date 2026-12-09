import { describe, expect, it } from 'vitest'
import { createFixedClock, systemClock, toIsoTimestamp } from './clock.js'

describe('systemClock', () => {
  it('returns the current epoch milliseconds', () => {
    const before = Date.now()
    const now = systemClock.now()
    expect(now).toBeGreaterThanOrEqual(before)
    expect(now).toBeLessThanOrEqual(Date.now())
  })
})

describe('createFixedClock', () => {
  it('starts at the given time and advances by the step on each read', () => {
    const clock = createFixedClock(Date.parse('2026-12-09T10:00:00.000Z'), 100)
    expect(clock.now()).toBe(Date.parse('2026-12-09T10:00:00.000Z'))
    expect(clock.now()).toBe(Date.parse('2026-12-09T10:00:00.100Z'))
  })

  it('does not advance with the default step', () => {
    const clock = createFixedClock(5)
    expect([clock.now(), clock.now()]).toEqual([5, 5])
  })

  it('keeps separate clocks independent', () => {
    const a = createFixedClock(0, 1)
    const b = createFixedClock(0, 1)
    a.now()
    expect(b.now()).toBe(0)
  })
})

describe('toIsoTimestamp', () => {
  it('formats epoch milliseconds as UTC ISO 8601', () => {
    expect(toIsoTimestamp(0)).toBe('1970-01-01T00:00:00.000Z')
  })
})
