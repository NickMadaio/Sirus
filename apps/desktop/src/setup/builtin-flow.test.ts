import { AppApiError, type BuiltinModelInfo, type PullInfo } from '@sirus/app-api'
import { describe, expect, it, vi } from 'vitest'
import { getBuiltin, loadBuiltin, phaseOf, sizeNote } from './builtin-flow.js'

const builtin: BuiltinModelInfo = {
  name: 'built:2b',
  approxGb: 2.7,
  numCtx: 8192,
  installed: false,
  loaded: false,
}

describe('phaseOf and sizeNote', () => {
  it('reads the row from what the core says', () => {
    expect(phaseOf(builtin)).toEqual({ kind: 'missing' })
    expect(phaseOf({ ...builtin, installed: true })).toEqual({ kind: 'installed' })
    expect(phaseOf({ ...builtin, installed: true, loaded: true })).toEqual({ kind: 'ready' })
  })

  it('shows a size only when it is known', () => {
    expect(sizeNote(builtin)).toBe('~2.7 GB')
    expect(sizeNote({ ...builtin, approxGb: 0 })).toMatch(/depends/)
  })
})

describe('getBuiltin', () => {
  const sleep = () => Promise.resolve()

  it('starts the download once and follows it to the end', async () => {
    const steps: PullInfo[] = [
      { status: 'pulling', model: 'built:2b', completedBytes: 5, totalBytes: 10 },
      { status: 'done', model: 'built:2b' },
    ]
    const pullInfo = vi.fn(() => Promise.resolve(steps.shift() ?? { status: 'done' as const }))
    const pullModel = vi.fn(() =>
      Promise.resolve({ status: 'pulling' as const, model: 'built:2b' }),
    )
    const seen: PullInfo[] = []
    const result = await getBuiltin({ pullModel, pullInfo, loadModel: vi.fn() }, builtin, {
      intervalMs: 0,
      sleep,
      onProgress: (info) => seen.push(info),
    })
    expect(result).toBeNull()
    expect(pullModel).toHaveBeenCalledTimes(1)
    expect(pullModel).toHaveBeenCalledWith('built:2b')
    expect(seen.at(-1)?.status).toBe('done')
  })

  it('returns the reason a download failed', async () => {
    const result = await getBuiltin(
      {
        pullModel: () => Promise.resolve({ status: 'pulling' as const }),
        pullInfo: () => Promise.resolve({ status: 'error' as const, error: 'Check the name.' }),
        loadModel: vi.fn(),
      },
      builtin,
      { intervalMs: 0, sleep, onProgress: () => undefined },
    )
    expect(result).toBe('Check the name.')
  })

  it('says so when the download was cancelled (the core went idle)', async () => {
    const result = await getBuiltin(
      {
        pullModel: () => Promise.resolve({ status: 'pulling' as const }),
        pullInfo: () => Promise.resolve({ status: 'idle' as const }),
        loadModel: vi.fn(),
      },
      builtin,
      { intervalMs: 0, sleep, onProgress: () => undefined },
    )
    expect(result).toBe('The download was cancelled.')
  })

  it('returns a refusal to start', async () => {
    const result = await getBuiltin(
      {
        pullModel: () =>
          Promise.reject(new AppApiError('pull_busy', 'Already downloading x.', 409)),
        pullInfo: vi.fn(),
        loadModel: vi.fn(),
      },
      builtin,
      { intervalMs: 0, sleep, onProgress: () => undefined },
    )
    expect(result).toBe('Already downloading x.')
  })
})

describe('loadBuiltin', () => {
  it('loads with the context the core named', async () => {
    const loadModel = vi.fn(() =>
      Promise.resolve({ model: 'built:2b', numCtx: 8192, status: 'loaded' as const }),
    )
    expect(await loadBuiltin({ loadModel }, builtin)).toBeNull()
    expect(loadModel).toHaveBeenCalledWith({ model: 'built:2b', numCtx: 8192 })
  })

  it('says why it was not loaded', async () => {
    const result = await loadBuiltin(
      { loadModel: () => Promise.reject(new AppApiError('wont_fit', 'It needs 4 GB.', 409)) },
      builtin,
    )
    expect(result).toBe('It needs 4 GB.')
  })
})
