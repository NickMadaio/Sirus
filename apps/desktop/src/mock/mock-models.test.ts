import type { ModelSummary, PullInfo } from '@sirus/app-api'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createMockModels } from './mock-models.js'

const GIB = 1024 ** 3
const base = {
  capabilities: { tools: true, vision: false, thinking: false, embedding: false },
  loaded: false,
  ownedBySirus: false,
} as const

function setup(initial: readonly ModelSummary[]) {
  let models = initial
  const mock = createMockModels({ get: () => models, set: (next) => (models = next) }, () =>
    Date.parse('2026-12-09T10:00:00.000Z'),
  )
  return { mock, models: () => models }
}

afterEach(() => {
  vi.useRealTimers()
})

describe('mock models', () => {
  it('reports loaded models by who loaded them', async () => {
    const { mock } = setup([
      { ...base, name: 'a', sizeBytes: 4 * GIB, loaded: true, ownedBySirus: true },
      { ...base, name: 'b', sizeBytes: 2 * GIB, loaded: true },
    ])
    const memory = await mock.client.systemMemory()
    expect(memory.loaded.map((m) => [m.name, m.owner])).toEqual([
      ['a', 'sirus'],
      ['b', 'other'],
    ])
    expect(memory.sirusBytes).toBe(4 * GIB)
    expect(memory.otherBytes).toBe(2 * GIB)
  })

  it("loads a model that fits and makes it SIRUS's", async () => {
    const { mock, models } = setup([{ ...base, name: 'small', sizeBytes: 2 * GIB }])
    await expect(mock.client.loadModel({ model: 'small', numCtx: 4096 })).resolves.toMatchObject({
      status: 'loaded',
      numCtx: 4096,
    })
    expect(models()[0]).toMatchObject({ loaded: true, ownedBySirus: true })
    await expect(mock.client.loadModel({ model: 'small' })).resolves.toMatchObject({
      status: 'already_loaded',
    })
  })

  it('refuses a model that would not fit, and an unknown one', async () => {
    const { mock, models } = setup([{ ...base, name: 'huge', sizeBytes: 60 * GIB }])
    await expect(mock.client.loadModel({ model: 'huge' })).rejects.toMatchObject({
      code: 'wont_fit',
      status: 409,
    })
    expect(models()[0]?.loaded).toBe(false)
    await expect(mock.client.loadModel({ model: 'ghost' })).rejects.toMatchObject({ status: 404 })
  })

  it('marks what fits and what does not', () => {
    const { mock } = setup([])
    const [small, huge] = mock.withFit([
      { ...base, name: 'small', sizeBytes: 2 * GIB },
      { ...base, name: 'huge', sizeBytes: 60 * GIB },
    ])
    expect(small?.loadFit?.fits).toBe(true)
    expect(huge?.loadFit?.fits).toBe(false)
  })

  it('pulls with progress, then lists the model', async () => {
    vi.useFakeTimers()
    const { mock, models } = setup([])
    const seen: PullInfo[] = []
    mock.onPull((info) => seen.push(info))
    expect((await mock.client.pullModel('qwen3.5:2b')).status).toBe('pulling')
    await expect(mock.client.pullModel('other:1b')).rejects.toMatchObject({ code: 'pull_busy' })
    await vi.advanceTimersByTimeAsync(10_000)
    expect(seen.at(-1)).toEqual({ status: 'done', model: 'qwen3.5:2b' })
    expect(seen.some((info) => (info.completedBytes ?? 0) > 0)).toBe(true)
    expect(models().map((m) => m.name)).toEqual(['qwen3.5:2b'])
    expect((await mock.client.pullInfo()).status).toBe('done')
  })

  it('cancels a pull: goes idle, adds no model and lets another start', async () => {
    vi.useFakeTimers()
    const { mock, models } = setup([])
    await mock.client.pullModel('qwen3.5:2b')
    await vi.advanceTimersByTimeAsync(700)
    expect(await mock.client.cancelPull()).toEqual({ status: 'idle' })
    await vi.advanceTimersByTimeAsync(10_000)
    expect((await mock.client.pullInfo()).status).toBe('idle')
    expect(models()).toEqual([])
    expect((await mock.client.pullModel('other:1b')).status).toBe('pulling')
  })
})
