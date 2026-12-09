import { describe, expect, it } from 'vitest'
import { fakeClock } from './__fixtures__/fixtures.js'
import { createBudget, createSourceLimiter } from './limiter.js'

describe('createSourceLimiter', () => {
  it('spaces starts by the interval, even when queued at once', async () => {
    const clock = fakeClock(0)
    const limiter = createSourceLimiter(2000, clock)
    const starts: number[] = []
    const task = () => {
      starts.push(clock.now())
      return Promise.resolve()
    }
    await Promise.all([limiter.run(task), limiter.run(task), limiter.run(task)])
    expect(starts).toEqual([0, 2000, 4000])
  })

  it('does not wait when enough time has passed, and survives a failing task', async () => {
    const clock = fakeClock(0)
    const limiter = createSourceLimiter(1000, clock)
    await expect(limiter.run(() => Promise.reject(new Error('boom')))).rejects.toThrow('boom')
    clock.advance(5000)
    const at = await limiter.run(() => Promise.resolve(clock.now()))
    expect(at).toBe(5000)
  })
})

describe('createBudget', () => {
  it('stops handing out requests at the cap', () => {
    const budget = createBudget(2)
    expect([budget.take(), budget.take(), budget.take()]).toEqual([true, true, false])
    expect(budget.used()).toBe(2)
  })
})
