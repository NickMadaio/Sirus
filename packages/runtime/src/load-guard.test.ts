import { describe, expect, it } from 'vitest'
import { checkLoadSafety, type LoadGuardInput } from './load-guard.js'
import { loadedModel, modelInfo } from './testing/models.js'

const GIB = 1024 ** 3
const info = modelInfo('m:4b')
const base: LoadGuardInput = {
  info,
  numCtx: 16384,
  loaded: [],
  roster: [info],
  totalMemBytes: 64 * GIB,
  allowLoad: false,
}

describe('checkLoadSafety', () => {
  it('uses a model that is loaded at the requested context, with no fuss', () => {
    const result = checkLoadSafety({ ...base, loaded: [loadedModel('m:4b', 16384)] })
    expect(result).toEqual({ proceed: true, notice: undefined })
  })

  it('refuses a cold load without allowLoad and says what would happen', () => {
    const result = checkLoadSafety({
      ...base,
      loaded: [loadedModel('big:30b', 8192)],
      totalMemBytes: 16 * GIB,
    })
    expect(result.proceed).toBe(false)
    if (result.proceed) return
    expect(result.overridable).toBe(true)
    expect(result.refusal).toContain('m:4b is not loaded')
    expect(result.refusal).toMatch(/about \d+ s/)
    expect(result.refusal).toContain('big:30b')
  })

  it('says so when nothing else is loaded', () => {
    const result = checkLoadSafety(base)
    if (result.proceed) throw new Error('expected a refusal')
    expect(result.refusal).toContain('Nothing else is loaded')
  })

  it('refuses, even with allowLoad, a load that would need another app model unloaded', () => {
    const result = checkLoadSafety({
      ...base,
      loaded: [loadedModel('big:30b', 8192)],
      totalMemBytes: 12 * GIB,
      allowLoad: true,
    })
    if (result.proceed) throw new Error('expected a refusal')
    expect(result.overridable).toBe(false)
    expect(result.refusal).toContain('big:30b')
  })

  it('allows a cold load with allowLoad', () => {
    const result = checkLoadSafety({ ...base, allowLoad: true })
    expect(result.proceed && result.notice).toContain('Loading m:4b')
  })

  it('refuses a context change that would reload, unless allowLoad', () => {
    const loaded = [loadedModel('m:4b', 16384)]
    const refused = checkLoadSafety({ ...base, loaded, numCtx: 32768 })
    if (refused.proceed) throw new Error('expected a refusal')
    expect(refused.refusal).toContain('16384')
    expect(refused.refusal).toContain('32768')
    expect(refused.refusal).toContain('reloads')
    const allowed = checkLoadSafety({ ...base, loaded, numCtx: 32768, allowLoad: true })
    expect(allowed.proceed && allowed.notice).toContain('Reloading')
  })

  it('never lets allowLoad override what planLoad refuses', () => {
    const tooBig = checkLoadSafety({ ...base, totalMemBytes: 2 * GIB, allowLoad: true })
    if (tooBig.proceed) throw new Error('expected a refusal')
    expect(tooBig.overridable).toBe(false)
    const missing = checkLoadSafety({ ...base, roster: [], allowLoad: true })
    if (missing.proceed) throw new Error('expected a refusal')
    expect(missing.refusal).toContain('not installed')
  })

  it('never lets allowLoad reload a loaded model at a context that would evict another app model', () => {
    const result = checkLoadSafety({
      ...base,
      numCtx: 150000,
      loaded: [loadedModel('m:4b', 8192), loadedModel('big:30b', 8192)],
      totalMemBytes: 32 * GIB,
      allowLoad: true,
    })
    if (result.proceed) throw new Error('expected a refusal')
    expect(result.overridable).toBe(false)
    expect(result.refusal).toContain('big:30b')
  })

  it('refuses a reload that is too big for the runtime, even with allowLoad', () => {
    const result = checkLoadSafety({
      ...base,
      numCtx: 131072,
      loaded: [loadedModel('m:4b', 8192)],
      totalMemBytes: 4 * GIB,
      allowLoad: true,
    })
    if (result.proceed) throw new Error('expected a refusal')
    expect(result.overridable).toBe(false)
  })

  it('still allows a reload with allowLoad when the new context fits beside the others', () => {
    const result = checkLoadSafety({
      ...base,
      numCtx: 32768,
      loaded: [loadedModel('m:4b', 8192)],
      allowLoad: true,
    })
    expect(result.proceed && result.notice).toContain('Reloading')
  })

  it('knows a model SIRUS loaded, but still does not unload it to make room mid-session', () => {
    const result = checkLoadSafety({
      ...base,
      loaded: [loadedModel('big:30b', 8192)],
      totalMemBytes: 12 * GIB,
      allowLoad: true,
      ownedBy: new Set(['big:30b']),
    })
    if (result.proceed) throw new Error('expected a refusal')
    expect(result.overridable).toBe(false)
    expect(result.refusal).toContain('SIRUS loaded big:30b earlier')
    expect(result.refusal).toContain('unload it')
  })

  it('names only the foreign models as blockers when owned ones are not enough', () => {
    const result = checkLoadSafety({
      ...base,
      loaded: [loadedModel('big:30b', 8192), loadedModel('mine:8b', 8192)],
      totalMemBytes: 12 * GIB,
      allowLoad: true,
      ownedBy: new Set(['mine:8b']),
    })
    if (result.proceed) throw new Error('expected a refusal')
    expect(result.refusal).toContain('big:30b')
    expect(result.refusal).not.toContain('SIRUS loaded')
  })

  describe('with the free memory known (the same fit check as the loader)', () => {
    it('refuses a cold load that does not fit in free memory, even when allowed', () => {
      const result = checkLoadSafety({
        ...base,
        info: modelInfo('big:14b', { sizeBytes: 14 * GIB }),
        roster: [modelInfo('big:14b', { sizeBytes: 14 * GIB })],
        allowLoad: true,
        availableBytes: 6 * GIB,
      })
      expect(result).toMatchObject({ proceed: false, overridable: false, reason: 'not_allowed' })
      expect(result.proceed ? '' : result.refusal).toMatch(/needs about .* GB.*only .* GB/)
    })

    it('lets a load through that fits, and does not check a model that is already loaded', () => {
      expect(checkLoadSafety({ ...base, allowLoad: true, availableBytes: 40 * GIB })).toMatchObject(
        { proceed: true },
      )
      expect(
        checkLoadSafety({ ...base, loaded: [loadedModel('m:4b', 16384)], availableBytes: 1 }),
      ).toEqual({ proceed: true, notice: undefined })
    })
  })
})
