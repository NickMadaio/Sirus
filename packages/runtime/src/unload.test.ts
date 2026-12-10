import type { ChatRequest, LoadedModel } from '@sirus/contracts'
import { describe, expect, it, vi } from 'vitest'
import { loadedModel } from './testing/models.js'
import { collect, createTestCore, say, scriptedProvider, type Reply } from './testing/harness.js'

const BASE = Date.parse('2026-12-09T10:00:00.000Z')

interface Options {
  readonly loaded: readonly LoadedModel[]
  readonly script?: readonly Reply[]
  readonly allowColdLoad?: boolean
  /** Runs when SIRUS's request reaches the runtime, before it loads anything. */
  readonly beforeChat?: (state: { loaded: readonly LoadedModel[] }) => void
  /** The request fails before the runtime loads or streams anything. */
  readonly failLoad?: boolean
}

/**
 * A runtime whose loaded list the test controls. A chat loads its model, at the context and
 * keep-alive asked for, unless it is already there. Unload only records the call.
 */
async function setup(options: Options) {
  const state = { loaded: options.loaded }
  const unload = vi.fn((name: string) => {
    state.loaded = state.loaded.filter((model) => model.name !== name)
    return Promise.resolve()
  })
  const inner = scriptedProvider({ script: options.script ?? [say('ok')] })
  async function* chat(request: ChatRequest, signal: AbortSignal) {
    options.beforeChat?.(state)
    if (options.failLoad === true) throw new Error('load failed')
    if (!state.loaded.some((model) => model.name === request.model)) {
      const keep = request.keepAlive ?? 300
      state.loaded = [
        ...state.loaded,
        {
          ...loadedModel(request.model, request.numCtx),
          expiresAt: new Date(keep < 0 ? BASE + 9e9 : BASE + 2000 + keep * 1000).toISOString(),
        },
      ]
    }
    yield* inner.chat(request, signal)
  }
  const provider = {
    ...inner,
    chat,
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
  it('owns a model its own request cold-loaded, once the runtime shows that instance', async () => {
    const t = await setup({ loaded: [], allowColdLoad: true })
    await t.core.models()
    await runTurn(t.core)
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
    expect(await owned(t)).toBe(true)
    t.state.loaded = []
    await t.core.models()
    t.state.loaded = [loadedModel('m:4b', 16384)]
    expect(await owned(t)).toBe(false)
  })

  it('scenario B: a load that failed is not owned when another app loads it soon after', async () => {
    const t = await setup({ loaded: [], allowColdLoad: true, failLoad: true })
    await expect(runTurn(t.core)).resolves.toBeUndefined()
    t.state.loaded = [loadedModel('m:4b', 16384)]
    expect(await owned(t)).toBe(false)
  })

  it('scenario C: another app loading it between the look and the request is not ours', async () => {
    const t = await setup({
      loaded: [],
      allowColdLoad: true,
      beforeChat: (state) => {
        state.loaded = [loadedModel('m:4b', 16384)]
      },
    })
    await runTurn(t.core)
    expect(await owned(t)).toBe(false)
  })

  it('scenario A: after ours expired and another app reloaded it, it is not ours', async () => {
    const t = await setup({ loaded: [], allowColdLoad: true })
    await runTurn(t.core)
    t.state.loaded = [
      {
        ...loadedModel('m:4b', 16384),
        expiresAt: new Date(BASE + 3_600_000).toISOString(),
      },
    ]
    expect(await owned(t)).toBe(false)
  })
})

describe('unloadModel', () => {
  it('unloads an owned model, that model only', async () => {
    const t = await setup({ loaded: [], allowColdLoad: true })
    await runTurn(t.core)
    t.state.loaded = [...t.state.loaded, loadedModel('theirs:70b', 8192)]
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
      message: expect.stringContaining('Another app loaded') as unknown,
      details: { conflict: true, needsConfirm: true },
    })
    expect(t.unload).not.toHaveBeenCalled()
  })

  it("unloads another app's model only when the user confirmed it", async () => {
    const t = await setup({ loaded: [loadedModel('theirs:70b', 8192), loadedModel('x:1b', 4096)] })
    await t.core.models()
    await t.core.unloadModel('theirs:70b', { confirmed: true })
    expect(t.unload.mock.calls).toEqual([['theirs:70b']])
    expect(t.state.loaded.map((model) => model.name)).toEqual(['x:1b'])
  })

  it('still refuses a confirmed unload while a turn is running', async () => {
    const t = await setup({
      loaded: [loadedModel('theirs:70b', 8192)],
      allowColdLoad: true,
      script: ['hang'],
    })
    const session = await t.core.sessions.create()
    const turn = await t.core.startTurn(session.id, { text: 'hi', model: 'm:4b' })
    await expect(t.core.unloadModel('theirs:70b', { confirmed: true })).rejects.toThrow(
      /still running/,
    )
    expect(t.unload).not.toHaveBeenCalled()
    t.core.cancel(turn.turnId)
    await collect(turn.events)
    await turn.done
  })

  it('refuses a confirmed unload of a model that is not loaded', async () => {
    const t = await setup({ loaded: [] })
    await expect(t.core.unloadModel('m:4b', { confirmed: true })).rejects.toThrow(/not loaded/)
    expect(t.unload).not.toHaveBeenCalled()
  })

  it("never unloads another app's model on its own: a turn, a load, a warm-up or models()", async () => {
    const t = await setup({
      loaded: [loadedModel('theirs:70b', 8192), loadedModel('theirs:9b', 8192)],
      allowColdLoad: true,
    })
    await t.core.models()
    await runTurn(t.core)
    await t.core.loadModel('m:4b').catch(() => undefined)
    await t.core.memoryStatus()
    await t.core.models()
    expect(t.unload).not.toHaveBeenCalled()
    expect(t.state.loaded.map((model) => model.name)).toEqual(
      expect.arrayContaining(['theirs:70b', 'theirs:9b']),
    )
  })

  it('holds the model while it unloads: a turn that starts meanwhile is refused, then allowed', async () => {
    const t = await setup({ loaded: [], allowColdLoad: true })
    await runTurn(t.core)
    await t.core.models()
    let finish: () => void = () => undefined
    t.unload.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve
        }),
    )
    const pending = t.core.unloadModel('m:4b')
    await vi.waitFor(() => {
      expect(t.unload).toHaveBeenCalledTimes(1)
    })
    const session = await t.core.sessions.create()
    await expect(t.core.startTurn(session.id, { text: 'hi', model: 'm:4b' })).rejects.toThrow(
      /being unloaded/,
    )
    finish()
    await pending
    const turn = await t.core.startTurn(session.id, { text: 'hi', model: 'm:4b' })
    await collect(turn.events)
  })

  it('refuses a model that is not loaded', async () => {
    const t = await setup({ loaded: [] })
    await expect(t.core.unloadModel('m:4b')).rejects.toThrow(/not loaded/)
    expect(t.unload).not.toHaveBeenCalled()
  })

  it('refuses while a turn is running', async () => {
    const t = await setup({ loaded: [], allowColdLoad: true, script: [say('ok'), 'hang'] })
    await runTurn(t.core)
    const session = await t.core.sessions.create()
    const turn = await t.core.startTurn(session.id, { text: 'hi', model: 'm:4b' })
    await t.core.models()
    await expect(t.core.unloadModel('m:4b')).rejects.toThrow(/still running/)
    expect(t.unload).not.toHaveBeenCalled()
    t.core.cancel(turn.turnId)
    await collect(turn.events)
    await turn.done
    await t.core.unloadModel('m:4b')
    expect(t.unload).toHaveBeenCalledTimes(1)
  })

  it('re-checks the instance at unload time and refuses one another app has refreshed', async () => {
    const t = await setup({ loaded: [], allowColdLoad: true })
    await runTurn(t.core)
    t.state.loaded = t.state.loaded.map((model) => ({
      ...model,
      expiresAt: new Date(BASE + 3_600_000).toISOString(),
    }))
    await expect(t.core.unloadModel('m:4b')).rejects.toThrow(/Another app loaded/)
    expect(t.unload).not.toHaveBeenCalled()
  })

  it('has nothing to do on a runtime that cannot unload', async () => {
    const t = await createTestCore({ script: [], loaded: [] })
    await expect(t.core.unloadModel('m:4b')).rejects.toThrow(/nothing to unload/)
  })
})
