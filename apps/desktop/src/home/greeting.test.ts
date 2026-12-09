import { describe, expect, it } from 'vitest'
import { greetingFor } from './greeting.js'

describe('greetingFor', () => {
  it('greets by time of day', () => {
    expect(greetingFor(0)).toBe('Good morning.')
    expect(greetingFor(11)).toBe('Good morning.')
    expect(greetingFor(12)).toBe('Good afternoon.')
    expect(greetingFor(17)).toBe('Good afternoon.')
    expect(greetingFor(18)).toBe('Good evening.')
    expect(greetingFor(23)).toBe('Good evening.')
  })
})
