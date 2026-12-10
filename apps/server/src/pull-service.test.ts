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

describe('pullFailure', () => {
  it('does not leak the runtime text for an unknown failure', () => {
    expect(pullFailure(new Error('secret path /Users/x'))).not.toContain('/Users')
  })
})
