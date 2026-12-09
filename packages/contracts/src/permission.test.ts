import { describe, expect, it } from 'vitest'
import {
  PermissionTierSchema,
  PolicyDecisionSchema,
  SideEffectsSchema,
  tierDecision,
} from './permission.js'

describe('PermissionTierSchema', () => {
  it('lists auto, confirm and deny', () => {
    expect(PermissionTierSchema.options).toEqual(['auto', 'confirm', 'deny'])
  })
})

describe('SideEffectsSchema', () => {
  it('lists none, local and external', () => {
    expect(SideEffectsSchema.options).toEqual(['none', 'local', 'external'])
  })
})

describe('tierDecision', () => {
  it.each([
    ['auto', 'run'],
    ['confirm', 'ask'],
    ['deny', 'block'],
  ] as const)('maps %s to %s', (tier, action) => {
    const decision = tierDecision(tier)
    expect(decision.action).toBe(action)
    expect(PolicyDecisionSchema.parse(decision)).toEqual(decision)
  })
})

describe('PolicyDecisionSchema', () => {
  it('requires a reason', () => {
    expect(PolicyDecisionSchema.safeParse({ action: 'run', reason: '' }).success).toBe(false)
  })
})

describe('PolicyDecisionSchema lines', () => {
  it('takes optional card lines', () => {
    const decision = { action: 'ask', reason: 'r', lines: ['Deletes 3 files'] }
    expect(PolicyDecisionSchema.parse(decision)).toEqual(decision)
    expect(PolicyDecisionSchema.safeParse({ action: 'ask', reason: 'r', lines: [1] }).success).toBe(
      false,
    )
  })
})
