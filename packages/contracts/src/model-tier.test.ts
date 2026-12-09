import { describe, expect, it } from 'vitest'
import {
  COMPACTION_THRESHOLD,
  MIN_AGENT_NUM_CTX,
  MODEL_TIERS,
  ModelTierSchema,
  TIER_DEFAULTS,
} from './model-tier.js'

describe('ModelTierSchema', () => {
  it('lists the three tiers', () => {
    expect(MODEL_TIERS).toEqual(['small', 'standard', 'large'])
    expect(ModelTierSchema.safeParse('weak').success).toBe(false)
  })
})

describe('TIER_DEFAULTS', () => {
  it('sets context defaults per tier', () => {
    expect(TIER_DEFAULTS.small).toMatchObject({ numCtx: 32768, longNumCtx: 131072 })
    expect(TIER_DEFAULTS.standard).toMatchObject({ numCtx: 65536, longNumCtx: 131072 })
    expect(TIER_DEFAULTS.large).toMatchObject({ numCtx: 32768, longNumCtx: 65536 })
  })

  it('gives bigger tiers a larger step cap', () => {
    expect(TIER_DEFAULTS.small.stepCap).toBe(15)
    expect(TIER_DEFAULTS.large.stepCap).toBe(40)
    expect(TIER_DEFAULTS.standard.stepCap).toBeGreaterThan(TIER_DEFAULTS.small.stepCap)
  })

  it('never defaults below the agent minimum context', () => {
    for (const tier of MODEL_TIERS) {
      expect(TIER_DEFAULTS[tier].numCtx).toBeGreaterThanOrEqual(MIN_AGENT_NUM_CTX)
    }
  })

  it('is frozen', () => {
    expect(Object.isFrozen(TIER_DEFAULTS)).toBe(true)
    expect(Object.isFrozen(TIER_DEFAULTS.small)).toBe(true)
  })

  it('compacts at 70% of the window', () => {
    expect(COMPACTION_THRESHOLD).toBe(0.7)
  })
})
