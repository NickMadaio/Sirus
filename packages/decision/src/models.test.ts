import { describe, expect, it } from 'vitest'
import { decisionModelFor, isDecisionModel } from './models.js'

const GIB = 1024 ** 3

describe('decisionModelFor', () => {
  it('uses the small model below 24 GiB and the 4b from there', () => {
    expect(decisionModelFor(16 * GIB).name).toBe('tev1:0.8b')
    expect(decisionModelFor(24 * GIB).name).toBe('tev1:4b')
  })
  it('lets the user choose another', () => {
    expect(decisionModelFor(8 * GIB, ' nimble ')).toEqual({ name: 'nimble', approxMb: 0 })
    expect(decisionModelFor(8 * GIB, '  ').name).toBe('tev1:0.8b')
  })
})

describe('isDecisionModel', () => {
  it('knows the families and the configured name', () => {
    expect(isDecisionModel('tev1:4b')).toBe(true)
    expect(isDecisionModel('clef:cloud')).toBe(true)
    expect(isDecisionModel('qwen3.5:2b')).toBe(false)
    expect(isDecisionModel('my/odd', 'my/odd')).toBe(true)
  })
})
