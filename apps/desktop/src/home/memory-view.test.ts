import type { ModelSummary, SystemMemory } from '@sirus/app-api'
import { describe, expect, it } from 'vitest'
import { canUnload, fitHint, memoryBar, memorySummary, ownerLabel } from './memory-view.js'

const GIB = 1024 ** 3
const memory: SystemMemory = {
  totalBytes: 32 * GIB,
  availableBytes: 8 * GIB,
  gpuBudgetBytes: 21 * GIB,
  marginBytes: 1.5 * GIB,
  sirusBytes: 8 * GIB,
  otherBytes: 16 * GIB,
  loaded: [],
}

const model = (patch: Partial<ModelSummary>): ModelSummary => ({
  name: 'm',
  sizeBytes: 2 * GIB,
  capabilities: { tools: true, vision: false, thinking: false, embedding: false },
  loaded: false,
  ownedBySirus: false,
  ...patch,
})

describe('memoryBar', () => {
  it('shares the total between SIRUS, other apps and free', () => {
    expect(memoryBar(memory)).toEqual({ sirusPct: 25, otherPct: 50, freePct: 25 })
  })

  it('never goes past 100 together, and survives a zero total', () => {
    const odd = memoryBar({ ...memory, totalBytes: 0 })
    expect(odd.sirusPct + odd.otherPct + odd.freePct).toBeLessThanOrEqual(100)
    const full = memoryBar({ ...memory, sirusBytes: 30 * GIB, otherBytes: 30 * GIB })
    expect(full.sirusPct + full.otherPct + full.freePct).toBeLessThanOrEqual(100)
  })
})

describe('memorySummary', () => {
  it('says free, SIRUS and other apps in one line', () => {
    expect(memorySummary(memory)).toMatch(/free of .* SIRUS .* other apps/)
  })
})

describe('fitHint', () => {
  it('says nothing for a loaded model', () => {
    expect(fitHint(model({ loaded: true }))).toBeUndefined()
  })

  it('shows only the size when the fit is unknown', () => {
    expect(fitHint(model({}))).toEqual({ text: '2.0 GB', fits: undefined })
  })

  it('says whether it fits now', () => {
    const fits = fitHint(model({ loadFit: { needsBytes: 5 * GIB, fits: true } }))
    expect(fits).toMatchObject({ fits: true })
    expect(fits?.text).toMatch(/needs ~.*fits/)
    const wont = fitHint(model({ loadFit: { needsBytes: 50 * GIB, fits: false } }))
    expect(wont).toMatchObject({ fits: false })
    expect(wont?.text).toMatch(/won't fit now/)
  })
})

describe('owners', () => {
  it('offers unload only for what SIRUS loaded', () => {
    expect(canUnload('sirus')).toBe(true)
    expect(canUnload('other')).toBe(false)
    expect(ownerLabel('other')).toBe('Loaded by another app')
    expect(ownerLabel('sirus')).toBe('Loaded by SIRUS')
  })
})
