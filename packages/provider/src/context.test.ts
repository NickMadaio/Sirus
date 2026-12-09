import { describe, expect, it } from 'vitest'
import { contextFor } from './context.js'

describe('contextFor', () => {
  it('returns the tier defaults from Docs/05 §1', () => {
    expect(contextFor('small', false)).toBe(32768)
    expect(contextFor('standard', false)).toBe(65536)
    expect(contextFor('large', false)).toBe(32768)
  })
  it('returns the long window in long mode', () => {
    expect(contextFor('small', true)).toBe(131072)
    expect(contextFor('standard', true)).toBe(131072)
    expect(contextFor('large', true)).toBe(65536)
  })
  it('defaults to the normal window', () => {
    expect(contextFor('standard')).toBe(65536)
  })
})
