import { describe, expect, it } from 'vitest'
import { fitContext, loadBytes, loadFit, MIN_LOAD_NUM_CTX } from './load-fit.js'
import { LOAD_OVERHEAD_BYTES } from '@sirus/provider'

const GIB = 1024 ** 3
const KIB = 1024

const base = {
  sizeBytes: 2 * GIB,
  numCtx: 32768,
  resident: [],
  totalMemBytes: 32 * GIB,
  availableBytes: 20 * GIB,
}

describe('loadBytes', () => {
  it("uses the model's own KV figure when it is known", () => {
    expect(loadBytes({ ...base, kvBytesPerToken: 16 * KIB })).toBe(
      2 * GIB + 32768 * 16 * KIB + LOAD_OVERHEAD_BYTES,
    )
  })

  it('falls back to a size-scaled estimate, well under 128 KiB for a small model', () => {
    const small = loadBytes({ ...base, sizeBytes: 0.8 * GIB })
    expect(small).toBeLessThan(0.8 * GIB + 32768 * 128 * KIB + LOAD_OVERHEAD_BYTES)
  })

  it('shows a small-KV model needing far less than the old blanket estimate', () => {
    const old = 2 * GIB + 32768 * 128 * KIB + LOAD_OVERHEAD_BYTES
    expect(loadBytes({ ...base, kvBytesPerToken: 8 * KIB })).toBeLessThan(old * 0.6)
  })
})

describe('fitContext', () => {
  it('keeps the wanted context when it fits', () => {
    const result = fitContext({ ...base, kvBytesPerToken: 16 * KIB })
    expect(result.numCtx).toBe(32768)
    expect(result.fit.fits).toBe(true)
  })

  it('halves the context until the load fits', () => {
    // 2 GiB + 2 GiB overhead + ctx x 112 KiB; 6 GiB of room allows 16K (1.75 GiB) but not 32K (3.5).
    const input = { ...base, availableBytes: 7.5 * GIB, kvBytesPerToken: 112 * KIB }
    expect(loadFit(input).fits).toBe(false)
    const result = fitContext(input)
    expect(result.numCtx).toBe(16384)
    expect(result.fit.fits).toBe(true)
  })

  it('never goes below the floor: it answers the wanted context and its refusal', () => {
    const result = fitContext({ ...base, availableBytes: 3 * GIB, kvBytesPerToken: 112 * KIB })
    expect(result.numCtx).toBe(32768)
    expect(result.fit.fits).toBe(false)
    expect(MIN_LOAD_NUM_CTX).toBe(16384)
  })
})
