import type { ModelDetails, ModelInfo } from '@sirus/contracts'
import { describe, expect, it } from 'vitest'
import { createRosterCache, ROSTER_TTL_MS } from './roster-cache.js'
import { details, modelInfo } from './testing/models.js'

function setup(options: { fail?: boolean } = {}) {
  const state = { now: 0, lists: 0, shows: 0, roster: [modelInfo('a')] as readonly ModelInfo[] }
  const provider = {
    listModels: async (): Promise<readonly ModelInfo[]> => {
      await Promise.resolve()
      state.lists += 1
      if (options.fail === true && state.lists === 1) throw new Error('down')
      return state.roster
    },
    showModel: async (name: string): Promise<ModelDetails> => {
      await Promise.resolve()
      state.shows += 1
      return details(name)
    },
  }
  const cache = createRosterCache(provider, () => state.now)
  return { state, cache }
}

describe('roster cache', () => {
  it('asks the runtime once inside the window, and again after it', async () => {
    const { state, cache } = setup()
    await cache.list()
    await cache.list()
    expect(state.lists).toBe(1)
    state.now = ROSTER_TTL_MS + 1
    await cache.list()
    expect(state.lists).toBe(2)
  })

  it('shares one request between callers that ask at the same time', async () => {
    const { state, cache } = setup()
    await Promise.all([cache.list(), cache.list(), cache.list()])
    expect(state.lists).toBe(1)
  })

  it('refresh always asks again and replaces what was kept', async () => {
    const { state, cache } = setup()
    await cache.list()
    state.roster = [modelInfo('a'), modelInfo('b')]
    expect(await cache.refresh()).toHaveLength(2)
    expect(await cache.list()).toHaveLength(2)
    expect(state.lists).toBe(2)
  })

  it('does not keep a failure', async () => {
    const { state, cache } = setup({ fail: true })
    await expect(cache.list()).rejects.toThrow('down')
    expect(await cache.list()).toHaveLength(1)
    expect(state.lists).toBe(2)
  })

  it('keeps each model details for the window', async () => {
    const { state, cache } = setup()
    await cache.show('a')
    await cache.show('a')
    await cache.show('b')
    expect(state.shows).toBe(2)
    state.now = ROSTER_TTL_MS + 1
    await cache.show('a')
    expect(state.shows).toBe(3)
  })
})
