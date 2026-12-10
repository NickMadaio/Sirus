import { join } from 'node:path'
import { createProfileStore } from '@sirus/models'
import { describe, expect, it } from 'vitest'
import { createRouting } from './routing.js'
import { modelInfo } from './testing/models.js'
import { scriptedProvider, tempDir } from './testing/harness.js'

function routingWith(listModels: () => Promise<ReturnType<typeof modelInfo>[]>) {
  let now = 0
  const provider = { ...scriptedProvider({ script: [] }), listModels }
  const routing = createRouting({
    provider,
    profiles: createProfileStore(join(tempDir('profiles'), 'profiles')),
    clock: { now: () => now },
    keepAliveSeconds: 1800,
    roles: undefined,
    policy: undefined,
    decision: {
      backend: { id: 'x', decide: () => Promise.reject(new Error('unused')) },
      model: 'tev1:0.8b',
      timeoutMs: 1500,
      shuffle: false,
    },
  })
  return {
    routing,
    advance: (ms: number) => {
      now += ms
    },
  }
}

describe('decisionReady', () => {
  it('is false for a model the runtime lists as hosted elsewhere', async () => {
    const t = routingWith(() => Promise.resolve([{ ...modelInfo('tev1:0.8b'), remote: true }]))
    expect(await t.routing.decisionReady()).toBe(false)
  })

  it('asks the runtime at most once in 30 seconds', async () => {
    let calls = 0
    const t = routingWith(() => {
      calls += 1
      return Promise.resolve([modelInfo('tev1:0.8b')])
    })
    expect(await t.routing.decisionReady()).toBe(true)
    expect(await t.routing.decisionReady()).toBe(true)
    expect(calls).toBe(1)
    t.advance(31_000)
    await t.routing.decisionReady()
    expect(calls).toBe(2)
  })

  it('does not wait on a slow runtime, and does not remember that it was slow', async () => {
    let calls = 0
    const t = routingWith(() => {
      calls += 1
      return calls === 1 ? new Promise(() => undefined) : Promise.resolve([modelInfo('tev1:0.8b')])
    })
    const started = Date.now()
    expect(await t.routing.decisionReady()).toBe(false)
    expect(Date.now() - started).toBeLessThan(3000)
    expect(await t.routing.decisionReady()).toBe(true)
  })
})
