import { describe, expect, it } from 'vitest'
import { DecisionModelNameSchema, decisionModelFor, isDecisionModel } from './models.js'

describe('decisionModelFor', () => {
  it('is the 0.8b by default, on every machine', () => {
    expect(decisionModelFor().name).toBe('tev1:0.8b')
    expect(decisionModelFor('  ').name).toBe('tev1:0.8b')
  })
  it('has no larger decision model of its own: another tag is only a user choice, size unknown', () => {
    expect(decisionModelFor('tev1:4b')).toEqual({ name: 'tev1:4b', approxMb: 0 })
  })
  it('lets the user choose another local model', () => {
    expect(decisionModelFor(' nimble ')).toEqual({ name: 'nimble', approxMb: 0 })
  })
  it('ignores a cloud model or a name that is not name[:tag]', () => {
    for (const bad of ['tev1:cloud', 'big:120b-cloud', 'https://x.test/m', 'a/b']) {
      expect(decisionModelFor(bad).name).toBe('tev1:0.8b')
    }
  })
})

describe('DecisionModelNameSchema', () => {
  it('is the strict pull name without cloud tags', () => {
    expect(DecisionModelNameSchema.safeParse('tev1:0.8b').success).toBe(true)
    expect(DecisionModelNameSchema.safeParse('tev1:cloud').success).toBe(false)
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
