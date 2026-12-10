import { SirusError, type PullProgress } from '@sirus/contracts'
import type { PullInfo } from '@sirus/app-api'
import { describe, expect, it } from 'vitest'
import { createPullService, pullFailure } from './pull-service.js'

const flush = (): Promise<void> => new Promise((resolve) => setImmediate(resolve))

function source(steps: readonly (PullProgress | Error)[]) {
  const asked: string[] = []
  return {
    asked,
    pullModel: (name: string): AsyncIterable<PullProgress> => {
      asked.push(name)
      return (async function* () {
        for (const step of steps) {
          if (step instanceof Error) throw step
          yield step
          await flush()
        }
      })()
    },
  }
}

describe('pull service', () => {
  it('starts idle, answers at once and ends done with the last frame sent', async () => {
    let clock = 0
    const src = source([
      { status: 'pulling manifest' },
      { status: 'pulling a', completedBytes: 10, totalBytes: 100 },
      { status: 'success' },
    ])
    const pull = createPullService(src, () => (clock += 1000))
    const seen: PullInfo[] = []
    pull.subscribe((info) => seen.push(info))
    expect(pull.info()).toEqual({ status: 'idle' })
    expect(pull.start('qwen3.5:2b')).toMatchObject({ status: 'pulling', model: 'qwen3.5:2b' })
    await flush()
    await flush()
    await flush()
    await flush()
    expect(src.asked).toEqual(['qwen3.5:2b'])
    expect(seen.at(-1)).toEqual({ status: 'done', model: 'qwen3.5:2b' })
    expect(seen.some((info) => info.completedBytes === 10 && info.totalBytes === 100)).toBe(true)
  })

  it('refuses a second download while one runs', async () => {
    const pull = createPullService(source([{ status: 'a' }, { status: 'b' }]))
    pull.start('one:1b')
    expect(() => pull.start('two:1b')).toThrow(/Already downloading one:1b/)
    await flush()
    await flush()
    await flush()
  })

  it('reports a failure in plain words', async () => {
    const pull = createPullService(
      source([new SirusError('model_not_found', 'file does not exist')]),
    )
    pull.start('nope:1b')
    await flush()
    await flush()
    expect(pull.info()).toMatchObject({ status: 'error', model: 'nope:1b' })
    expect(pull.info().error).toMatch(/no model with that name/)
  })

  it('throttles frames while bytes arrive', async () => {
    const steps = Array.from({ length: 20 }, (_, i) => ({
      status: 'pulling a',
      completedBytes: i,
      totalBytes: 20,
    }))
    const pull = createPullService(source(steps), () => 0)
    const seen: PullInfo[] = []
    pull.subscribe((info) => seen.push(info))
    pull.start('m:1b')
    for (let i = 0; i < 30; i += 1) await flush()
    expect(seen.length).toBeLessThan(6)
    expect(seen.at(-1)?.status).toBe('done')
  })
})

const GIB = 1024 ** 3

/** A source that waits on its signal after the first step, as a long download does. */
function endlessSource(first: PullProgress) {
  const state: { signal: AbortSignal | undefined } = { signal: undefined }
  return {
    state,
    pullModel: (_name: string, signal?: AbortSignal): AsyncIterable<PullProgress> => {
      state.signal = signal
      return (async function* () {
        yield first
        await new Promise<void>((resolve) => {
          signal?.addEventListener('abort', () => {
            resolve()
          })
        })
        throw new Error('aborted')
      })()
    },
  }
}

describe('pull service cancel', () => {
  it('aborts the download, goes idle at once and allows a new one', async () => {
    const src = endlessSource({ status: 'pulling a', completedBytes: 1, totalBytes: 100 })
    const pull = createPullService(src)
    pull.start('m:1b')
    await flush()
    expect(pull.cancel()).toEqual({ status: 'idle' })
    await flush()
    expect(src.state.signal?.aborted).toBe(true)
    expect(pull.info()).toEqual({ status: 'idle' })
    expect(() => pull.start('n:1b')).not.toThrow()
    pull.close()
    await flush()
  })

  it('is harmless when nothing is downloading', () => {
    expect(createPullService(source([])).cancel()).toEqual({ status: 'idle' })
  })
})

describe('pull service listeners', () => {
  it('keeps going when one listener throws (a dead SSE writer)', async () => {
    const pull = createPullService(source([{ status: 'a' }, { status: 'success' }]), () => 1e9)
    const good: PullInfo[] = []
    pull.subscribe(() => {
      throw new Error('socket closed')
    })
    pull.subscribe((info) => good.push(info))
    pull.start('m:1b')
    for (let i = 0; i < 6; i += 1) await flush()
    expect(good.at(-1)).toEqual({ status: 'done', model: 'm:1b' })
  })
})

describe('pull service disk check', () => {
  const big = { status: 'pulling a', completedBytes: 0, totalBytes: 10 * GIB }

  it('refuses when the download is bigger than free disk less 2 GiB, and stops it', async () => {
    const src = endlessSource(big)
    const pull = createPullService(src, Date.now, {
      freeDiskBytes: () => Promise.resolve(11 * GIB),
    })
    pull.start('big:14b')
    for (let i = 0; i < 5; i += 1) await flush()
    expect(src.state.signal?.aborted).toBe(true)
    const info = pull.info()
    expect(info.status).toBe('error')
    expect(info.error).toMatch(/not enough disk space.*10\.0 GB.*2\.0 GB spare/i)
  })

  it('goes ahead when there is room, and when it cannot tell (with a note)', async () => {
    const room = createPullService(source([big, { status: 'success' }]), () => 1e9, {
      freeDiskBytes: () => Promise.resolve(100 * GIB),
    })
    room.start('a:1b')
    for (let i = 0; i < 6; i += 1) await flush()
    expect(room.info().status).toBe('done')

    const unknown = createPullService(source([big, { status: 'success' }]), () => 1e9, {
      freeDiskBytes: () => Promise.resolve(undefined),
    })
    const seen: PullInfo[] = []
    unknown.subscribe((info) => seen.push(info))
    unknown.start('b:1b')
    for (let i = 0; i < 6; i += 1) await flush()
    expect(unknown.info().status).toBe('done')
    expect(seen.some((info) => /disk space was not checked/i.test(info.note ?? ''))).toBe(true)
  })
})

describe('pullFailure', () => {
  it('does not leak the runtime text for an unknown failure', () => {
    expect(pullFailure(new Error('secret path /Users/x'))).not.toContain('/Users')
  })
})
