import { describe, expect, it, vi } from 'vitest'
import { createDecisionWarmup } from './decision-warmup.js'
import { WontFitError } from './model-loader.js'
import { createRouting } from './routing.js'
import { modelInfo } from './testing/models.js'
import { scriptedProvider } from './testing/harness.js'

const ok = { model: 'tev1:0.8b', numCtx: 2048, status: 'loaded' } as const
const turn = {
  text: 'hello there',
  attachments: undefined,
  cwd: '/nowhere',
  skill: 'auto' as const,
  orchestrator: true,
  signal: new AbortController().signal,
}

function setup(load: () => Promise<typeof ok>) {
  let clock = 0
  const warmup = createDecisionWarmup({
    model: 'tev1:0.8b',
    loader: { load: vi.fn(load) },
    via: () => Promise.resolve(),
    presence: () => Promise.resolve('here'),
    now: () => clock,
    retryMs: 1000,
  })
  const provider = scriptedProvider({ script: [], models: [modelInfo('m:4b')], loaded: [] })
  const routing = createRouting({
    provider,
    profiles: { readFresh: () => Promise.resolve(undefined) } as never,
    clock: { now: () => clock },
    keepAliveSeconds: 1800,
    roles: undefined,
    policy: undefined,
    decision: {
      backend: { id: 'x', decide: () => Promise.reject(new Error('unused')) },
      model: 'tev1:0.8b',
      timeoutMs: 1500,
      shuffle: false,
    },
    warmup,
  })
  return {
    routing,
    warmup,
    tick: (ms: number) => {
      clock += ms
    },
  }
}

describe('why the orchestrator is not answering', () => {
  it('says warming only while a first load is in flight', async () => {
    const t = setup(() => new Promise(() => undefined))
    expect((await t.routing.decide(turn)).fallback).toBe('warming')
  })

  it('keeps saying it will not fit while it retries, instead of going back to warming up', async () => {
    let free = false
    const t = setup(() =>
      free ? Promise.resolve(ok) : Promise.reject(new WontFitError('Not enough memory.', 9, 1, [])),
    )
    await t.routing.decide(turn)
    await vi.waitFor(() => {
      expect(t.warmup.state().kind).toBe('wont_fit')
    })
    expect((await t.routing.decide(turn)).fallback).toBe('wont_fit')
    t.tick(1500)
    free = true
    // The retry is under way, but the last answer is still the truthful one.
    expect((await t.routing.decide(turn)).fallback).toBe('wont_fit')
    await vi.waitFor(() => {
      expect(t.warmup.state().kind).toBe('ready')
    })
  })

  it('reports a failed load as failed on every turn, not as warming up', async () => {
    const t = setup(() => Promise.reject(new Error('does not support generate')))
    await t.routing.decide(turn)
    await vi.waitFor(() => {
      expect(t.warmup.state().kind).toBe('failed')
    })
    expect((await t.routing.decide(turn)).fallback).toBe('failed')
    t.tick(1500)
    expect((await t.routing.decide(turn)).fallback).toBe('failed')
  })
})
