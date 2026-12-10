import type { ModelSummary, SystemMemory } from '@sirus/app-api'
import { describe, expect, it } from 'vitest'
import {
  fitHint,
  memoryBar,
  memoryHeadline,
  memorySummary,
  modelRoomBytes,
  orderLoaded,
  ownerLabel,
} from './memory-view.js'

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
  it('shares the model budget (not all RAM) between SIRUS, other apps and room', () => {
    // budget 21, SIRUS 8, other 6 -> room 7 (free 8 less the 1.5 margin caps it at 6.5)
    const bar = memoryBar({ ...memory, otherBytes: 6 * GIB })
    expect(bar).toEqual({ sirusPct: 38, otherPct: 29, freePct: 31 })
  })

  it('clamps overflow: never past 100 together, and survives a zero budget', () => {
    const odd = memoryBar({ ...memory, gpuBudgetBytes: 0 })
    expect(odd.sirusPct + odd.otherPct + odd.freePct).toBeLessThanOrEqual(100)
    const over = memoryBar({ ...memory, sirusBytes: 23 * GIB, otherBytes: 3.2 * GIB })
    expect(over).toEqual({ sirusPct: 88, otherPct: 12, freePct: 0 })
  })
})

describe('modelRoomBytes', () => {
  it('is the budget left, capped by free memory less the margin, never negative', () => {
    expect(modelRoomBytes({ ...memory, otherBytes: 2 * GIB })).toBe(6.5 * GIB)
    expect(modelRoomBytes({ ...memory, sirusBytes: 23 * GIB })).toBe(0)
  })
})

describe('memorySummary', () => {
  it('reads the room against the model budget, not against all RAM', () => {
    const over = { ...memory, sirusBytes: 23 * GIB, otherBytes: 3.2 * GIB, availableBytes: 0 }
    expect(memorySummary(over)).toBe(
      'Room for models: 0 MB of 21.0 GB · SIRUS 23.0 GB · other apps 3.2 GB · 32.0 GB RAM',
    )
  })
})

describe('memoryHeadline', () => {
  it('says the room for models against the model budget', () => {
    expect(memoryHeadline(memory)).toBe('0 MB free for models of 21.0 GB')
    expect(memoryHeadline({ ...memory, otherBytes: 2 * GIB })).toBe(
      '6.5 GB free for models of 21.0 GB',
    )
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
  it('labels who loaded a model', () => {
    expect(ownerLabel('other')).toBe('Loaded by another app')
    expect(ownerLabel('sirus')).toBe('Loaded by SIRUS')
  })
})

describe('memoryBar over budget', () => {
  it('keeps other apps visible when models hold more than the budget', () => {
    const bar = memoryBar({ ...memory, sirusBytes: 23 * GIB, otherBytes: 3.2 * GIB })
    expect(bar.otherPct).toBeGreaterThan(0)
    expect(bar.sirusPct + bar.otherPct + bar.freePct).toBeLessThanOrEqual(100)
  })
})

describe('orderLoaded', () => {
  const at = (name: string, owner: 'sirus' | 'other') => ({
    name,
    owner,
    sizeBytes: 1,
    vramBytes: 1,
    contextLength: 1,
    expiresAt: '2026-12-09T10:30:00.000Z',
  })
  const list = [at('a', 'other'), at('b', 'sirus'), at('c', 'other'), at('d', 'sirus')]

  it("puts SIRUS's own first and keeps each group's order", () => {
    expect(orderLoaded(list).map((m) => m.name)).toEqual(['b', 'd', 'a', 'c'])
  })

  it('puts the model in use first, whoever loaded it', () => {
    expect(orderLoaded(list, 'c').map((m) => m.name)).toEqual(['c', 'b', 'd', 'a'])
  })

  it('does not change the list it was given', () => {
    orderLoaded(list)
    expect(list.map((m) => m.name)).toEqual(['a', 'b', 'c', 'd'])
  })
})
