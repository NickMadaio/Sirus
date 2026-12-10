import { SirusError } from '@sirus/contracts'
import { describe, expect, it, vi } from 'vitest'
import { createDecisionWarmup } from './decision-warmup.js'
import { WontFitError } from './model-loader.js'

const ok = { model: 'tev1:0.8b', numCtx: 2048, status: 'loaded' } as const

const via = vi.fn(() => Promise.resolve())

function make(load: () => Promise<typeof ok>, presence: 'here' | 'missing' | 'remote' = 'here') {
  let clock = 0
  const loader = { load: vi.fn(load) }
  const warmup = createDecisionWarmup({
    model: 'tev1:0.8b',
    loader,
    via,
    presence: () => Promise.resolve(presence),
    now: () => clock,
    retryMs: 1000,
  })
  return {
    warmup,
    loader,
    tick: (ms: number) => {
      clock += ms
    },
  }
}

describe('createDecisionWarmup', () => {
  it('loads through the loader with no signal, so nothing can cancel it', async () => {
    const t = make(() => Promise.resolve(ok))
    const pending = t.warmup.start()
    expect(t.warmup.state().kind).toBe('warming')
    expect((await pending).kind).toBe('ready')
    // Decision models answer only the decision route, so the load goes through it.
    expect(t.loader.load).toHaveBeenCalledWith('tev1:0.8b', undefined, undefined, { via })
  })

  it('shares one load between callers', async () => {
    const t = make(() => Promise.resolve(ok))
    await Promise.all([t.warmup.start(), t.warmup.start()])
    expect(t.loader.load).toHaveBeenCalledTimes(1)
  })

  it('does not load a model that is not installed', async () => {
    const t = make(() => Promise.resolve(ok), 'missing')
    expect((await t.warmup.start()).kind).toBe('not_installed')
    expect(t.loader.load).not.toHaveBeenCalled()
  })

  it('refuses a model the runtime lists as hosted elsewhere, and never loads it', async () => {
    const t = make(() => Promise.resolve(ok), 'remote')
    const state = await t.warmup.start()
    expect(state.kind).toBe('remote')
    expect(state.kind === 'remote' && state.message).toContain('your Mac only')
    expect(t.loader.load).not.toHaveBeenCalled()
  })

  it('keeps the loader reason when it will not fit, and retries only after a while', async () => {
    const t = make(() => Promise.reject(new WontFitError('Not enough memory for tev1.', 9, 1, [])))
    const state = await t.warmup.start()
    expect(state).toEqual({ kind: 'wont_fit', message: 'Not enough memory for tev1.' })
    await t.warmup.start()
    expect(t.loader.load).toHaveBeenCalledTimes(1)
    t.tick(1500)
    await t.warmup.start()
    expect(t.loader.load).toHaveBeenCalledTimes(2)
  })

  it('records another failure with its message', async () => {
    const t = make(() => Promise.reject(new Error('boom')))
    expect(await t.warmup.start()).toEqual({ kind: 'failed', message: 'boom' })
  })

  it('treats a load already under way elsewhere as warming, not a failure', async () => {
    const conflict = new SirusError('validation', 'busy', { details: { conflict: true } })
    const t = make(() => Promise.reject(conflict))
    expect((await t.warmup.start()).kind).toBe('warming')
  })

  it('checks again after a reset, because the model may have been unloaded', async () => {
    const t = make(() => Promise.resolve(ok))
    await t.warmup.start()
    t.warmup.reset()
    await t.warmup.start()
    expect(t.loader.load).toHaveBeenCalledTimes(2)
  })
})
