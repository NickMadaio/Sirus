import { describe, expect, it } from 'vitest'
import { shouldDowngrade, type CallRecord } from './downgrade.js'

const GOOD: CallRecord = { validAfterRepair: true, http5xx: false, leaked: false }

/** 50 good calls with the first `count` replaced by `bad`. */
const withBad = (count: number, bad: Partial<CallRecord>): readonly CallRecord[] =>
  Array.from({ length: 50 }, (_, index) => (index < count ? { ...GOOD, ...bad } : GOOD))

describe('shouldDowngrade', () => {
  it('keeps the mode when all 50 calls are good', () => {
    expect(shouldDowngrade(withBad(0, {}))).toBe(false)
  })

  it('needs a full window of 50 calls before it judges', () => {
    expect(shouldDowngrade(Array.from({ length: 49 }, () => ({ ...GOOD, http5xx: true })))).toBe(
      false,
    )
  })

  it('drops at valid-after-repair below 90%, not at exactly 90%', () => {
    expect(shouldDowngrade(withBad(5, { validAfterRepair: false }))).toBe(false)
    expect(shouldDowngrade(withBad(6, { validAfterRepair: false }))).toBe(true)
  })

  it('drops at HTTP 5xx above 2%, not at exactly 2%', () => {
    expect(shouldDowngrade(withBad(1, { http5xx: true }))).toBe(false)
    expect(shouldDowngrade(withBad(2, { http5xx: true }))).toBe(true)
  })

  it('drops at leaks above 5%, not at 2 of 50', () => {
    expect(shouldDowngrade(withBad(2, { leaked: true }))).toBe(false)
    expect(shouldDowngrade(withBad(3, { leaked: true }))).toBe(true)
  })

  it('looks only at the last 50 calls and leaves the input alone', () => {
    const old = Array.from({ length: 30 }, () => ({ ...GOOD, http5xx: true }))
    const window = [...old, ...withBad(0, {})]
    const copy = [...window]
    expect(shouldDowngrade(window)).toBe(false)
    expect(window).toEqual(copy)
  })
})
