import { describe, expect, it } from 'vitest'
import {
  deriveContext,
  deriveTier,
  deriveToolBudget,
  parseParameterBillions,
  type ToolBudgetFacts,
} from './derive-tier.js'

const GB = 1024 ** 3

describe('parseParameterBillions', () => {
  it.each([
    ['9B', 9],
    ['4.0B', 4],
    ['30.5B', 30.5],
    ['7b-instruct', 7],
    ['270M', 0.27],
    ['1T', 1000],
    ['500K', 0.0005],
  ])('reads %s', (text, billions) => {
    expect(parseParameterBillions(text)).toBeCloseTo(billions)
  })

  it.each([[''], ['unknown'], [undefined]])('gives undefined for %s', (text) => {
    expect(parseParameterBillions(text)).toBeUndefined()
  })
})

describe('deriveTier', () => {
  it.each([
    ['4B', 'small'],
    ['9B', 'small'],
    ['11.9B', 'small'],
    ['12B', 'standard'],
    ['27B', 'standard'],
    ['30.5B', 'standard'],
    ['31B', 'large'],
    ['80B', 'large'],
  ])('%s is %s', (parameterSize, tier) => {
    expect(deriveTier({ parameterSize, sizeBytes: 1 })).toBe(tier)
  })

  it.each([
    [5 * GB, 'small'],
    [8 * GB, 'standard'],
    [20 * GB, 'standard'],
    [21 * GB, 'large'],
  ])('falls back to file size: %d bytes is %s', (sizeBytes, tier) => {
    expect(deriveTier({ parameterSize: 'unknown', sizeBytes })).toBe(tier)
    expect(deriveTier({ sizeBytes })).toBe(tier)
  })
})

describe('deriveToolBudget', () => {
  const strong: ToolBudgetFacts = {
    callMode: 'native',
    tier: 'standard',
    argAccuracy: 1,
    callRestraint: true,
    sequentialOk: true,
    parallelCalls: 'parallel',
  }

  it.each([
    ['chatOnly', { callMode: 'chatOnly' }, 1],
    ['text', { callMode: 'text' }, 3],
    ['json', { callMode: 'json' }, 5],
    ['strong native', {}, 15],
    ['strong native on a small model is capped', { tier: 'small' }, 8],
    ['native, sequential only', { parallelCalls: 'sequentialOnly' }, 8],
    ['native, sloppy arguments', { argAccuracy: 0.6 }, 5],
    ['native, no restraint', { callRestraint: false }, 5],
    ['native, weak and small', { argAccuracy: 0.6, tier: 'small' }, 5],
    ['native, no sequence', { sequentialOk: false }, 8],
  ] as const)('%s', (_label, patch, budget) => {
    expect(deriveToolBudget({ ...strong, ...patch })).toBe(budget)
  })
})

describe('deriveContext', () => {
  it('recommends the largest proven step not above the probed context', () => {
    expect(deriveContext(15564, 16384)).toEqual({
      maxUsefulCtx: 15564,
      recommendedNumCtx: 16384,
      measured: true,
    })
    expect(deriveContext(31000, 32768).recommendedNumCtx).toBe(32768)
    expect(deriveContext(7800, 8192).recommendedNumCtx).toBe(8192)
  })

  it('does not recommend a step the probe never reached', () => {
    expect(deriveContext(15000, 16384).recommendedNumCtx).toBe(16384)
    expect(deriveContext(15000, 8192).recommendedNumCtx).toBe(8192)
  })

  it('steps down when the larger sizes failed', () => {
    expect(deriveContext(8100, 32768).recommendedNumCtx).toBe(8192)
  })

  it('rounds down to a multiple of 1024 below the smallest step', () => {
    expect(deriveContext(5000, 16384).recommendedNumCtx).toBe(4096)
    expect(deriveContext(1100, 16384).recommendedNumCtx).toBe(1024)
    expect(deriveContext(1100.9, 16384).maxUsefulCtx).toBe(1100)
  })

  it('falls back to the minimum when nothing was measured', () => {
    expect(deriveContext(0, 16384)).toEqual({
      maxUsefulCtx: 1024,
      recommendedNumCtx: 1024,
      measured: false,
    })
  })
})
