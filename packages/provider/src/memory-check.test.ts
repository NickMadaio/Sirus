import { describe, expect, it } from 'vitest'
import type { LoadedModel } from '@sirus/contracts'
import {
  DEFAULT_KV_BYTES_PER_TOKEN,
  checkFit,
  LOAD_OVERHEAD_BYTES,
  checkMemoryForLoad,
  estimateLoadBytes,
  gpuBudgetBytes,
} from './memory-check.js'

const GIB = 1024 ** 3
const loaded = (name: string, gib: number, contextLength = 32768): LoadedModel => ({
  name,
  digest: `d-${name}`,
  sizeBytes: gib * GIB,
  vramBytes: gib * GIB,
  contextLength,
  expiresAt: '2026-12-10T00:00:00.000Z',
})

describe('gpuBudgetBytes', () => {
  it('prefers the known wired limit', () => {
    expect(gpuBudgetBytes(48 * GIB, 30 * GIB)).toBe(30 * GIB)
  })
  it('falls back to 75% above 36 GB and two thirds at or below', () => {
    expect(gpuBudgetBytes(48 * GIB)).toBe(36 * GIB)
    expect(gpuBudgetBytes(16 * GIB, 0)).toBe(Math.floor((16 * GIB * 2) / 3))
  })
})

describe('estimateLoadBytes', () => {
  it('is weights plus KV (numCtx x bytes per token) plus overhead', () => {
    expect(estimateLoadBytes(10, 1000, 4)).toBe(10 + 4000 + LOAD_OVERHEAD_BYTES)
  })
})

describe('checkMemoryForLoad', () => {
  const base = { model: 'big', sizeBytes: 6 * GIB, numCtx: 32768, systemTotalBytes: 48 * GIB }

  it('is ok when it fits beside what is loaded, and evicts nothing', () => {
    const result = checkMemoryForLoad({ ...base, loaded: [loaded('a', 4)] })
    expect(result).toEqual({
      ok: true,
      neededBytes: 6 * GIB + 32768 * DEFAULT_KV_BYTES_PER_TOKEN + LOAD_OVERHEAD_BYTES,
      freeBytes: 32 * GIB,
      wouldEvict: [],
    })
  })

  it('reports the largest models it would have to evict, never evicting itself', () => {
    const resident = [loaded('a', 20), loaded('b', 10), loaded('c', 2)]
    const result = checkMemoryForLoad({
      ...base,
      sizeBytes: 12 * GIB,
      wiredLimitBytes: 36 * GIB,
      loaded: resident,
    })
    expect(result.ok).toBe(false)
    expect(result.freeBytes).toBe(4 * GIB)
    expect(result.wouldEvict.map((model) => model.name)).toEqual(['a'])
    expect(resident).toHaveLength(3)
  })

  it('lists everything when even that is not enough', () => {
    const result = checkMemoryForLoad({ ...base, sizeBytes: 100 * GIB, loaded: [loaded('a', 4)] })
    expect(result.ok).toBe(false)
    expect(result.wouldEvict).toHaveLength(1)
  })

  it('needs nothing for a model already resident at this context or larger', () => {
    const result = checkMemoryForLoad({ ...base, loaded: [loaded('big', 6, 32768)] })
    expect(result).toMatchObject({ ok: true, neededBytes: 0, wouldEvict: [] })
  })

  it('counts a resident model at a smaller context as free, since it reloads', () => {
    const result = checkMemoryForLoad({
      ...base,
      wiredLimitBytes: 15 * GIB,
      kvBytesPerToken: 64 * 1024,
      loaded: [loaded('big', 6, 8192)],
    })
    expect(result.freeBytes).toBe(15 * GIB)
    expect(result.ok).toBe(true)
  })
})

describe('checkFit', () => {
  const GIB_ = 1024 ** 3
  const base = { budgetBytes: 12 * GIB_, loadedVramBytes: 2 * GIB_, availableBytes: 10 * GIB_ }

  it('fits when both the budget and the free RAM have room', () => {
    const result = checkFit({ ...base, neededBytes: 6 * GIB_ })
    expect(result.fits).toBe(true)
    expect(result.roomBytes).toBe(8.5 * GIB_)
  })

  it('is limited by the budget left after the loaded models', () => {
    const result = checkFit({ ...base, neededBytes: 11 * GIB_, availableBytes: 64 * GIB_ })
    expect(result).toMatchObject({ fits: false, roomBytes: 10 * GIB_, budgetLeftBytes: 10 * GIB_ })
  })

  it('is limited by free RAM less the 1.5 GiB margin', () => {
    const result = checkFit({ ...base, neededBytes: 9 * GIB_ })
    expect(result.fits).toBe(false)
    expect(result.ramLeftBytes).toBe(8.5 * GIB_)
  })

  it('never goes below zero when little is free', () => {
    const result = checkFit({ ...base, neededBytes: 1, availableBytes: 1 * GIB_ })
    expect(result).toMatchObject({ fits: false, roomBytes: 0 })
  })
})
