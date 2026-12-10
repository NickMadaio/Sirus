import { AppApiError, type PullInfo } from '@sirus/app-api'
import { describe, expect, it, vi } from 'vitest'
import { watchPull } from './pull-flow.js'

describe('watchPull', () => {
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
    const result = await watchPull({ pullModel, pullInfo }, 'built:2b', {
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
    const result = await watchPull(
      {
        pullModel: () => Promise.resolve({ status: 'pulling' as const }),
        pullInfo: () => Promise.resolve({ status: 'error' as const, error: 'Check the name.' }),
      },
      'built:2b',
      { intervalMs: 0, sleep, onProgress: () => undefined },
    )
    expect(result).toBe('Check the name.')
  })

  it('says so when the download was cancelled (the core went idle)', async () => {
    const result = await watchPull(
      {
        pullModel: () => Promise.resolve({ status: 'pulling' as const }),
        pullInfo: () => Promise.resolve({ status: 'idle' as const }),
      },
      'built:2b',
      { intervalMs: 0, sleep, onProgress: () => undefined },
    )
    expect(result).toBe('The download was cancelled.')
  })

  it('returns a refusal to start', async () => {
    const result = await watchPull(
      {
        pullModel: () =>
          Promise.reject(new AppApiError('pull_busy', 'Already downloading x.', 409)),
        pullInfo: vi.fn(),
      },
      'built:2b',
      { intervalMs: 0, sleep, onProgress: () => undefined },
    )
    expect(result).toBe('Already downloading x.')
  })
})
