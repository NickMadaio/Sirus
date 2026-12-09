import { describe, expect, it } from 'vitest'
import { isSirusError } from './errors.js'
import { ModelProfileSchema, profileFileName } from './model-profile.js'
import { sampleProfile } from './testing.js'

describe('ModelProfileSchema', () => {
  it('accepts a complete profile', () => {
    const profile = sampleProfile()
    expect(ModelProfileSchema.parse(profile)).toEqual(profile)
  })

  it('accepts forced thinking with levels and a skipped vision test', () => {
    const base = sampleProfile()
    const profile = sampleProfile({
      thinking: 'forced',
      thinkLevels: ['low', 'medium', 'high'],
      tests: { ...base.tests, T10: { ...base.tests.T10, pass: null } },
    })
    expect(ModelProfileSchema.parse(profile).thinkLevels).toEqual(['low', 'medium', 'high'])
  })

  it.each([
    ['tier from the old scale', { tier: 'weak' }],
    ['unknown call mode', { callMode: 'xml' }],
    ['argAccuracy above 1', { argAccuracy: 1.2 }],
    ['jsonReliability below 0', { jsonReliability: -0.1 }],
    ['zero toolBudget', { toolBudget: 0 }],
    ['unknown edit format', { editFormat: 'udiff' }],
    ['unknown parallel mode', { parallelCalls: 'sometimes' }],
    ['unknown runtime kind', { runtimeKind: 'vllm' }],
    ['zero probeVersion', { probeVersion: 0 }],
    ['unknown sampling key', { sampling: { top_p: 0.9 } }],
    ['unknown key', { extra: true }],
  ])('rejects %s', (_label, patch) => {
    expect(ModelProfileSchema.safeParse({ ...sampleProfile(), ...patch }).success).toBe(false)
  })

  it('requires a result for every probe test', () => {
    const tests = Object.fromEntries(
      Object.entries(sampleProfile().tests).filter(([id]) => id !== 'T7'),
    )
    expect(ModelProfileSchema.safeParse({ ...sampleProfile(), tests }).success).toBe(false)
  })

  it('requires the test key to match the result id', () => {
    const base = sampleProfile()
    const tests = { ...base.tests, T3: { ...base.tests.T3, id: 'T4' } }
    expect(ModelProfileSchema.safeParse({ ...base, tests }).success).toBe(false)
  })
})

describe('profileFileName', () => {
  it('names the file after the digest', () => {
    expect(profileFileName('abc123')).toBe('abc123.json')
  })

  it('makes a prefixed digest filesystem-safe', () => {
    expect(profileFileName('sha256:abc123')).toBe('sha256-abc123.json')
  })

  it('rejects a digest that could escape the profiles folder', () => {
    let caught: unknown
    try {
      profileFileName('../etc/passwd')
    } catch (error) {
      caught = error
    }
    expect(isSirusError(caught) && caught.code === 'validation').toBe(true)
  })
})
