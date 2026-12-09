import type { LoadedModel } from '@sirus/contracts'
import { describe, expect, it, vi } from 'vitest'
import { loadedModel } from './testing/models.js'
import { collect, createTestCore, say, scriptedProvider, type Reply } from './testing/harness.js'

/** A runtime whose loaded list the test controls, with an unload that only records the call. */
async function setup(options: {
  readonly loaded: readonly LoadedModel[]
  readonly script?: readonly Reply[]
  readonly allowColdLoad?: boolean
}) {
  const state = { loaded: options.loaded }
  const unload = vi.fn((name: string) => {
    state.loaded = state.loaded.filter((model) => model.name !== name)
    return Promise.resolve()
  })
  const inner = scriptedProvider({ script: options.script ?? [say('ok')] })
  const provider = {
    ...inner,
    loadedModels: () => Promise.resolve(state.loaded),
    unloadModel: unload,
  }
  const t = await createTestCore({
    script: [],
    config: { allowColdLoad: options.allowColdLoad ?? false },
    deps: { provider },
  })
  return { ...t, state, unload }
}

async function runTurn(core: Awaited<ReturnType<typeof setup>>['core'], model = 'm:4b') {
  const session = await core.sessions.create()
  const turn = await core.startTurn(session.id, { text: 'hi', model })
  await collect(turn.events)
}

const owned = async (t: Awaited<ReturnType<typeof setup>>, name = 'm:4b') =>
  (await t.core.models()).models.find((model) => model.name === name)?.ownedBySirus

describe('models SIRUS loaded itself', () => {
  it('owns a model its own request cold-loaded, once the runtime shows it', async () => {
    const t = await setup({ loaded: [], allowColdLoad: true })
    await runTurn(t.core)
    t.state.loaded = [loadedModel('m:4b', 16384)]
    expect(await owned(t)).toBe(true)
  })

  it('never owns a model that was already loaded when SIRUS first saw it', async () => {
    const t = await setup({ loaded: [loadedModel('m:4b', 16384)], allowColdLoad: true })
    expect(await owned(t)).toBe(false)
    await runTurn(t.core)
    expect(await owned(t)).toBe(false)
  })

  it('does not own a model another app loaded, even if SIRUS then uses it', async () => {
    const t = await setup({ loaded: [], allowColdLoad: false })
    await t.core.models()
    t.state.loaded = [loadedModel('m:4b', 16384)]
    await runTurn(t.core)
    expect(await owned(t)).toBe(false)
  })

  it('stops owning a model once it has left the runtime', async () => {
    const t = await setup({ loaded: [], allowColdLoad: true })
    await runTurn(t.core)
    t.state.loaded = [loadedModel('m:4b', 16384)]
    expect(await owned(t)).toBe(true)
    t.state.loaded = []
    await t.core.models()
    t.state.loaded = [loadedModel('m:4b', 16384)]
    expect(await owned(t)).toBe(false)
  })
})

describe('unloadModel', () => {
  it('unloads an owned model, that model only', async () => {
    const t = await setup({ loaded: [], allowColdLoad: true })
    await runTurn(t.core)
    t.state.loaded = [loadedModel('m:4b', 16384), loadedModel('theirs:70b', 8192)]
    await t.core.unloadModel('m:4b')
    expect(t.unload).toHaveBeenCalledTimes(1)
    expect(t.unload).toHaveBeenCalledWith('m:4b')
    expect(t.state.loaded.map((model) => model.name)).toEqual(['theirs:70b'])
  })

  it('refuses a model SIRUS did not load, and does not call the runtime', async () => {
    const t = await setup({ loaded: [loadedModel('theirs:70b', 8192)] })
    await t.core.models()
    await expect(t.core.unloadModel('theirs:70b')).rejects.toMatchObject({
      code: 'validation',
      details: { conflict: true },
      message: expect.stringContaining('did not load') as unknown,
    })
    expect(t.unload).not.toHaveBeenCalled()
  })

  it('refuses a model that is not loaded', async () => {
    const t = await setup({ loaded: [] })
    await expect(t.core.unloadModel('m:4b')).rejects.toThrow(/not loaded/)
    expect(t.unload).not.toHaveBeenCalled()
  })

  it('refuses while a turn is running', async () => {
    const t = await setup({ loaded: [], allowColdLoad: true, script: ['hang'] })
    const session = await t.core.sessions.create()
    const turn = await t.core.startTurn(session.id, { text: 'hi', model: 'm:4b' })
    t.state.loaded = [loadedModel('m:4b', 16384)]
    await t.core.models()
    await expect(t.core.unloadModel('m:4b')).rejects.toThrow(/still running/)
    expect(t.unload).not.toHaveBeenCalled()
    t.core.cancel(turn.turnId)
    await collect(turn.events)
    await turn.done
    await t.core.unloadModel('m:4b')
    expect(t.unload).toHaveBeenCalledTimes(1)
  })

  it('has nothing to do on a runtime that cannot unload', async () => {
    const t = await createTestCore({ script: [], loaded: [] })
    await expect(t.core.unloadModel('m:4b')).rejects.toThrow(/nothing to unload/)
  })
})
