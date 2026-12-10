import { signal } from '@preact/signals'
import { AppApiError, type AppClient, type ModelSummary, type SystemMemory } from '@sirus/app-api'
import { describe, expect, it, vi } from 'vitest'
import { createModelState } from './model-state.js'

const memory: SystemMemory = {
  totalBytes: 10,
  availableBytes: 5,
  gpuBudgetBytes: 7,
  marginBytes: 1,
  sirusBytes: 0,
  otherBytes: 0,
  loaded: [],
}

function setup(overrides: Partial<AppClient> = {}) {
  const models = signal<readonly ModelSummary[]>([])
  const loadModelMock = vi.fn(() =>
    Promise.resolve({ model: 'm', numCtx: 1, status: 'loaded' as const }),
  )
  const client = {
    systemMemory: vi.fn(() => Promise.resolve(memory)),
    models: vi.fn(() => Promise.resolve([])),
    loadModel: loadModelMock,
    unloadModel: vi.fn(() => Promise.resolve({ unloaded: true as const, model: 'm' })),
    pullModel: vi.fn(() => Promise.resolve({ status: 'pulling' as const, model: 'm' })),
    ...overrides,
  } as unknown as AppClient
  return { state: createModelState(client, models), client, models, loadModelMock }
}

describe('model state', () => {
  it('loads, then reads memory and models again', async () => {
    const { state, loadModelMock } = setup()
    expect(await state.loadModel('m', 4096)).toBeNull()
    expect(loadModelMock).toHaveBeenCalledWith({ model: 'm', numCtx: 4096 })
    expect(state.memory.value).toEqual(memory)
  })

  it('omits the context when none was asked', async () => {
    const { state, loadModelMock } = setup()
    await state.loadModel('m')
    expect(loadModelMock).toHaveBeenCalledWith({ model: 'm' })
  })

  it('hands back the refusal in words, and still refreshes', async () => {
    const { state, client } = setup({
      loadModel: () => Promise.reject(new AppApiError('wont_fit', 'It needs 9 GB.', 409)),
    })
    expect(await state.loadModel('m')).toBe('It needs 9 GB.')
    // eslint-disable-next-line @typescript-eslint/unbound-method
    expect(client.systemMemory).toHaveBeenCalled()
  })

  it('unloads and reports a refusal', async () => {
    const ok = setup()
    expect(await ok.state.unloadModel('m')).toBeNull()
    const refused = setup({
      unloadModel: () => Promise.reject(new AppApiError('conflict', "Not SIRUS's.", 409)),
    })
    expect(await refused.state.unloadModel('m')).toBe("Not SIRUS's.")
  })

  it('turns the core asking for a confirm into a request, not a failure', async () => {
    const { state } = setup({
      unloadModel: () =>
        Promise.reject(new AppApiError('needs_confirm', 'Another app loaded m.', 409)),
    })
    expect(await state.unloadModel('m')).toEqual({
      needsConfirm: true,
      message: 'Another app loaded m.',
    })
  })

  it('passes the user’s confirmation on to the core', async () => {
    const { state, client } = setup()
    await state.unloadModel('m', true)
    // eslint-disable-next-line @typescript-eslint/unbound-method
    expect(client.unloadModel).toHaveBeenCalledWith('m', true)
  })

  it('keeps what it knew when the core cannot say', async () => {
    const { state } = setup({ systemMemory: () => Promise.reject(new Error('down')) })
    await state.refreshMemory()
    expect(state.memory.value).toBeNull()
  })

  it('starts a download and follows its frames, refreshing when it is done', async () => {
    const { state, client } = setup()
    expect(await state.pullModel('m')).toBeNull()
    expect(state.pull.value?.status).toBe('pulling')
    state.onPullStatus({ status: 'pulling', model: 'm', completedBytes: 5, totalBytes: 10 })
    expect(state.pull.value?.completedBytes).toBe(5)
    state.onPullStatus({ status: 'done', model: 'm' })
    await vi.waitFor(() => {
      // eslint-disable-next-line @typescript-eslint/unbound-method
      expect(client.systemMemory).toHaveBeenCalled()
    })
  })

  it('reports a download that would not start', async () => {
    const { state } = setup({
      pullModel: () => Promise.reject(new AppApiError('pull_busy', 'Already downloading x.', 409)),
    })
    expect(await state.pullModel('m')).toBe('Already downloading x.')
  })
})
