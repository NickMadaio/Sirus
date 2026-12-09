import type { LoadedModel, ModelInfo, ModelProvider } from '@sirus/contracts'
import type { ProfileStore } from '@sirus/models'
import { describe, expect, it, vi } from 'vitest'
import type * as loadGuard from './load-guard.js'
import { checkLoadSafety } from './load-guard.js'
import { createRosterCache } from './roster-cache.js'
import { commitTarget, resolveTarget, type TargetInput } from './target.js'
import { details, loadedModel, modelInfo } from './testing/models.js'

function setup(initial: readonly ModelInfo[]) {
  const state = { roster: initial, lists: 0, shows: 0 }
  const loaded: readonly LoadedModel[] = [loadedModel('a', 16_384), loadedModel('b', 16_384)]
  const provider = {
    id: 'fake',
    kind: 'ollama',
    listModels: async () => {
      await Promise.resolve()
      state.lists += 1
      return state.roster
    },
    loadedModels: async () => {
      await Promise.resolve()
      return loaded
    },
    showModel: async (name: string) => {
      await Promise.resolve()
      state.shows += 1
      return details(name)
    },
  } as unknown as ModelProvider
  const profiles = { readFresh: () => Promise.resolve(undefined) } as unknown as ProfileStore
  const roster = createRosterCache(provider, () => 0)
  const input = (model: string, extra: Partial<TargetInput> = {}): TargetInput => ({
    provider,
    profiles,
    roster,
    defaultModel: undefined,
    allowLoad: false,
    keepAliveSeconds: 300,
    nowMs: 0,
    totalMemBytes: 64 * 1024 ** 3,
    model,
    numCtx: undefined,
    ...extra,
  })
  return { state, input }
}

vi.mock('./load-guard.js', async (original) => {
  const real = await original<typeof loadGuard>()
  return { ...real, checkLoadSafety: vi.fn(real.checkLoadSafety) }
})

describe('resolveTarget with a kept roster', () => {
  it('asks the runtime for the installed list and details only once across turns', async () => {
    const { state, input } = setup([modelInfo('a'), modelInfo('b')])
    await resolveTarget(input('a'))
    await resolveTarget(input('a'))
    expect(state.lists).toBe(1)
    expect(state.shows).toBe(1)
  })

  it('looks again before saying a model is missing, and finds one pulled a moment ago', async () => {
    const { state, input } = setup([modelInfo('a')])
    await resolveTarget(input('a'))
    state.roster = [modelInfo('a'), modelInfo('b')]
    const target = await resolveTarget(input('b'))
    expect(target.info.name).toBe('b')
    expect(state.lists).toBe(2)
  })

  it('still reports a model that is really not installed, from the fresh list', async () => {
    const { input } = setup([modelInfo('a')])
    await expect(resolveTarget(input('nope'))).rejects.toMatchObject({
      code: 'model_not_found',
      message: expect.stringContaining('Installed: a') as string,
    })
  })

  it('checks load safety against the list that was just refreshed', async () => {
    const { state, input } = setup([modelInfo('a')])
    await resolveTarget(input('a'))
    state.roster = [modelInfo('a'), modelInfo('b')]
    await resolveTarget(input('b'))
    const last = vi.mocked(checkLoadSafety).mock.calls.at(-1)?.[0]
    expect(last?.roster.map((model) => model.name)).toEqual(['a', 'b'])
  })
})

describe('recording a planned load', () => {
  const ownership = () => ({
    observe: vi.fn(),
    recordLoad: vi.fn(),
    ownedNames: () => new Set<string>(),
  })

  it('waits for the caller to commit, and only a model that is not loaded is recorded', async () => {
    const { input } = setup([modelInfo('a'), modelInfo('c')])
    const owner = ownership()
    const extra = { ownership: owner as never, allowLoad: true }
    const cold = await resolveTarget(input('c', extra), { deferRecord: true })
    expect(owner.recordLoad).not.toHaveBeenCalled()
    commitTarget(input('c', extra), cold)
    expect(owner.recordLoad).toHaveBeenCalledWith('c', cold.numCtx, 0)
    owner.recordLoad.mockClear()
    const warm = await resolveTarget(input('a', extra), { deferRecord: true })
    commitTarget(input('a', extra), warm)
    expect(owner.recordLoad).not.toHaveBeenCalled()
  })

  it('still records at once when nothing defers it', async () => {
    const { input } = setup([modelInfo('a'), modelInfo('c')])
    const owner = ownership()
    await resolveTarget(input('c', { ownership: owner as never, allowLoad: true }))
    expect(owner.recordLoad).toHaveBeenCalledOnce()
  })
})
