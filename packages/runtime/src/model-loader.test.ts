import { join } from 'node:path'
import { createOwnership } from '@sirus/models'
import { createProfileStore } from '@sirus/models'
import type { LoadRequest, LoadedModel, ModelProvider } from '@sirus/contracts'
import { describe, expect, it, vi } from 'vitest'
import { WontFitError, createModelLoader } from './model-loader.js'
import { trackOwnership } from './owned-provider.js'
import { createRosterCache } from './roster-cache.js'
import { details, loadedModel, modelInfo } from './testing/models.js'
import { tempDir } from './testing/harness.js'

const GIB = 1024 ** 3
const NOW = Date.parse('2026-12-09T10:00:00.000Z')

interface Options {
  readonly installed?: readonly string[]
  readonly sizeBytes?: number
  /** Per-model sizes; others use `sizeBytes`. */
  readonly sizes?: Readonly<Record<string, number>>
  readonly loaded?: readonly LoadedModel[]
  readonly available?: number
  readonly total?: number
  readonly owned?: readonly string[]
}

function setup(options: Options = {}) {
  const state = { loaded: options.loaded ?? [] }
  const loads: LoadRequest[] = []
  const unloads: string[] = []
  const inner = {
    id: 'fake',
    kind: 'ollama',
    chat: () =>
      (async function* () {
        await Promise.resolve()
        yield* []
      })(),
    listModels: () =>
      Promise.resolve(
        (options.installed ?? ['small:2b']).map((name) =>
          modelInfo(name, { sizeBytes: options.sizes?.[name] ?? options.sizeBytes ?? 1.5 * GIB }),
        ),
      ),
    loadedModels: () => Promise.resolve(state.loaded),
    showModel: (name: string) => Promise.resolve(details(name)),
    unloadModel: (name: string) => {
      unloads.push(name)
      return Promise.resolve()
    },
    loadModel: vi.fn((request: LoadRequest) => {
      loads.push(request)
      state.loaded = [
        ...state.loaded,
        {
          ...loadedModel(request.model, request.numCtx),
          ...(options.sizeBytes === undefined
            ? {}
            : { sizeBytes: options.sizeBytes, vramBytes: options.sizeBytes }),
          expiresAt: new Date(NOW + 1_800_000).toISOString(),
        },
      ]
      return Promise.resolve()
    }),
  } as unknown as ModelProvider
  const ownership = createOwnership()
  const provider = trackOwnership(inner, ownership, () => NOW)
  for (const name of options.owned ?? []) {
    ownership.observe([], NOW)
    ownership.recordLoad(name, 4096, NOW)
    ownership.requestSent(name, [], NOW, 1800)
    const mine = state.loaded.find((entry) => entry.name === name)
    ownership.requestStreaming(
      name,
      mine === undefined ? [] : [{ ...mine, expiresAt: new Date(NOW + 600_000).toISOString() }],
      NOW,
    )
    ownership.requestEnded(name, NOW)
  }
  const roster = createRosterCache(provider, () => NOW)
  const loader = createModelLoader({
    provider,
    ownership,
    roster,
    profiles: createProfileStore(join(tempDir('profiles'), 'profiles')),
    totalMemBytes: options.total ?? 16 * GIB,
    availableMemBytes: () => Promise.resolve(options.available ?? 12 * GIB),
    now: () => NOW,
    keepAliveSeconds: 1800,
  })
  return { loader, loads, unloads, ownership, state }
}

describe('model loader context and refusal copy', () => {
  it('loads at a lower context when the usual one would not fit', async () => {
    const t = setup({ sizeBytes: 2 * GIB, total: 32 * GIB, available: 7.5 * GIB })
    const found = await t.loader.assess('small:2b')
    expect(found.fit.fits).toBe(true)
    expect(found.numCtx).toBeLessThan(found.reducedFrom ?? 0)
    await t.loader.load('small:2b')
    expect(t.loads[0]?.numCtx).toBe(found.numCtx)
  })

  it('keeps a context the caller chose, even when it will not fit', async () => {
    const t = setup({ sizeBytes: 2 * GIB, total: 32 * GIB, available: 6.5 * GIB })
    const found = await t.loader.assess('small:2b', 131072)
    expect(found.numCtx).toBe(131072)
    expect(found.fit.fits).toBe(false)
    expect(found.reducedFrom).toBeUndefined()
  })

  it('suggests the largest smaller installed model that fits, and names the other app models', async () => {
    const t = setup({
      installed: ['big:8b', 'tiny:1b', 'mid:3b'],
      sizes: { 'big:8b': 8 * GIB, 'tiny:1b': 1 * GIB, 'mid:3b': 3 * GIB },
      total: 32 * GIB,
      available: 10 * GIB,
      loaded: [loadedModel('theirs:8b', 4096)],
    })
    const found = await t.loader.assess('big:8b')
    expect(found.fit.fits).toBe(false)
    expect(found.smaller?.name).toBe('mid:3b')
    expect(found.others).toEqual(['theirs:8b'])
    const error = (await t.loader.load('big:8b').catch((e: unknown) => e)) as WontFitError
    expect(error.message).toContain('mid:3b is installed and fits')
    expect(error.message).toContain('theirs:8b was loaded by another app')
  })
})

describe('model loader', () => {
  it("loads a model that fits, warms it at the planned context and makes it SIRUS's", async () => {
    const t = setup()
    const result = await t.loader.load('small:2b')
    expect(result).toMatchObject({ model: 'small:2b', status: 'loaded' })
    expect(t.loads).toHaveLength(1)
    expect(t.loads[0]).toMatchObject({ model: 'small:2b', keepAliveSeconds: 1800 })
    expect(t.loads[0]?.numCtx).toBeGreaterThan(0)
    expect(t.ownership.isOwned('small:2b')).toBe(true)
  })

  it('loads through the way it is given when the runtime cannot generate for that model', async () => {
    const t = setup()
    const via = vi.fn((request: LoadRequest) => {
      t.state.loaded = [...t.state.loaded, loadedModel(request.model, request.numCtx)]
      return Promise.resolve()
    })
    const result = await t.loader.load('small:2b', undefined, undefined, { via })
    expect(result.status).toBe('loaded')
    expect(via).toHaveBeenCalledWith(
      expect.objectContaining({ model: 'small:2b', keepAliveSeconds: 1800 }),
      undefined,
    )
    expect(t.loads).toHaveLength(0)
    expect(t.ownership.isOwned('small:2b')).toBe(true)
  })

  it('still refuses a load that would not fit, whatever way it was given', async () => {
    const t = setup({ sizeBytes: 20 * GIB, available: 6 * GIB })
    const via = vi.fn(() => Promise.resolve())
    const error = await t.loader
      .load('small:2b', undefined, undefined, { via })
      .catch((e: unknown) => e)
    expect(error).toBeInstanceOf(WontFitError)
    expect(via).not.toHaveBeenCalled()
  })

  it('uses the context asked for', async () => {
    const t = setup()
    await t.loader.load('small:2b', 2048)
    expect(t.loads[0]?.numCtx).toBe(2048)
  })

  it('does nothing for a model that is already loaded, whoever loaded it', async () => {
    const t = setup({ loaded: [loadedModel('small:2b', 8192)] })
    const result = await t.loader.load('small:2b', 4096)
    expect(result.status).toBe('already_loaded')
    expect(t.loads).toHaveLength(0)
    expect(t.ownership.isOwned('small:2b')).toBe(false)
  })

  it('refuses a load that would not fit, with the numbers, and loads nothing', async () => {
    const t = setup({ sizeBytes: 20 * GIB, available: 6 * GIB })
    const error = await t.loader.load('small:2b').catch((e: unknown) => e)
    expect(error).toBeInstanceOf(WontFitError)
    expect((error as WontFitError).neededBytes).toBeGreaterThan(20 * GIB)
    expect((error as WontFitError).message).toMatch(/needs about .* GB, but only .* GB is free/)
    expect(t.loads).toHaveLength(0)
  })

  it('refuses when free RAM less the margin is too small, even inside the GPU budget', async () => {
    const t = setup({ sizeBytes: 3 * GIB, available: 4 * GIB })
    await expect(t.loader.load('small:2b')).rejects.toBeInstanceOf(WontFitError)
  })

  it("names SIRUS-loaded models whose unloading would make room, never another app's", async () => {
    const mine = {
      ...loadedModel('mine:8b', 4096),
      expiresAt: new Date(NOW + 600_000).toISOString(),
    }
    const theirs = { ...loadedModel('theirs:8b', 4096), sizeBytes: 5 * GIB, vramBytes: 5 * GIB }
    const t = setup({
      sizeBytes: 2 * GIB,
      total: 16 * GIB,
      available: 4 * GIB,
      loaded: [{ ...mine, sizeBytes: 5 * GIB, vramBytes: 5 * GIB }, theirs],
      owned: ['mine:8b'],
    })
    const error = (await t.loader.load('small:2b', 4096).catch((e: unknown) => e)) as WontFitError
    expect(error.unloadable).toEqual(['mine:8b'])
    expect(error.message).toContain('mine:8b')
    expect(error.message).toContain('theirs:8b was loaded by another app')
    expect(t.unloads).toEqual([])
  })

  it("offers nothing to unload when only another app's models are in the way", async () => {
    const theirs = { ...loadedModel('theirs:8b', 4096), sizeBytes: 9 * GIB, vramBytes: 9 * GIB }
    const t = setup({ sizeBytes: 3 * GIB, total: 12 * GIB, available: 2 * GIB, loaded: [theirs] })
    const error = (await t.loader.load('small:2b').catch((e: unknown) => e)) as WontFitError
    expect(error.unloadable).toEqual([])
    expect(error.message).toMatch(/another app's model/)
  })

  it('says a model that is not installed is missing', async () => {
    const t = setup()
    await expect(t.loader.load('ghost:1b')).rejects.toMatchObject({ code: 'model_not_found' })
  })

  it('refuses a second load of the same model while the first runs', async () => {
    const t = setup()
    const first = t.loader.load('small:2b')
    await expect(t.loader.load('small:2b')).rejects.toMatchObject({ code: 'validation' })
    await first
  })

  it('serializes loads of different models: the second sees the first and is refused', async () => {
    const t = setup({
      installed: ['a:14b', 'b:14b'],
      sizeBytes: 14 * GIB,
      total: 32 * GIB,
      available: 20 * GIB,
    })
    const results = await Promise.allSettled([
      t.loader.load('a:14b', 2048),
      t.loader.load('b:14b', 2048),
    ])
    expect(results[0].status).toBe('fulfilled')
    expect(results[1]).toMatchObject({ status: 'rejected' })
    const reason = (results[1] as PromiseRejectedResult).reason as WontFitError
    expect(reason).toBeInstanceOf(WontFitError)
    expect(reason.details).toMatchObject({ reason: 'wont_fit' })
    expect(t.loads.map((entry) => entry.model)).toEqual(['a:14b'])
    expect(t.ownership.isOwned('b:14b')).toBe(false)
  })

  it('keeps going after a failed load: the next one is not stuck behind it', async () => {
    const t = setup()
    await expect(t.loader.load('ghost:1b')).rejects.toBeDefined()
    await expect(t.loader.load('small:2b')).resolves.toMatchObject({ status: 'loaded' })
  })

  it('reports the context the model is loaded at, not the one asked for', async () => {
    const t = setup({ loaded: [loadedModel('small:2b', 8192)] })
    const result = await t.loader.load('small:2b', 4096)
    expect(result).toMatchObject({ status: 'already_loaded', numCtx: 8192 })
  })

  it('assesses without loading', async () => {
    const t = setup()
    const found = await t.loader.assess('small:2b')
    expect(found).toMatchObject({ alreadyLoaded: false })
    expect(found.fit.fits).toBe(true)
    expect(t.loads).toHaveLength(0)
  })
})
