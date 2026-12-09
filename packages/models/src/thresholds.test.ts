import { describe, expect, it } from 'vitest'
import {
  DOWNGRADE_MAX_HTTP_5XX_RATE,
  DOWNGRADE_MAX_LEAK_RATE,
  DOWNGRADE_MIN_VALID_AFTER_REPAIR,
  DOWNGRADE_WINDOW_CALLS,
  JSON_MODE_MIN_PASSES,
  NATIVE_MAX_LEAK_RATE,
  TEXT_MODE_MIN_PASSES,
} from './thresholds.js'

describe('S1 section 6 constants', () => {
  it('records the proposed pass bars', () => {
    expect(JSON_MODE_MIN_PASSES).toBe(5)
    expect(TEXT_MODE_MIN_PASSES).toBe(4)
    expect(NATIVE_MAX_LEAK_RATE).toBe(0)
    expect(DOWNGRADE_WINDOW_CALLS).toBe(50)
    expect(DOWNGRADE_MIN_VALID_AFTER_REPAIR).toBe(0.9)
    expect(DOWNGRADE_MAX_HTTP_5XX_RATE).toBe(0.02)
    expect(DOWNGRADE_MAX_LEAK_RATE).toBe(0.05)
  })
})
