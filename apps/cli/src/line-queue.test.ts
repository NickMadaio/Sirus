import { describe, expect, it } from 'vitest'
import { createLineQueue } from './line-queue.js'

describe('createLineQueue', () => {
  it('hands out lines pushed before anyone reads, in order', async () => {
    const queue = createLineQueue()
    queue.push('a')
    queue.push('b')
    expect(await queue.read()).toBe('a')
    expect(await queue.read()).toBe('b')
  })

  it('wakes a waiting reader when a line arrives', async () => {
    const queue = createLineQueue()
    const pending = queue.read()
    queue.push('late')
    expect(await pending).toBe('late')
  })

  it('resolves undefined at the end, for waiting and later readers', async () => {
    const queue = createLineQueue()
    const waiting = queue.read()
    queue.push('x')
    queue.push('y')
    queue.end()
    expect(await waiting).toBe('x')
    expect(await queue.read()).toBe('y')
    expect(await queue.read()).toBeUndefined()
    const second = createLineQueue()
    const early = second.read()
    second.close()
    expect(await early).toBeUndefined()
  })

  it('rejects a read that is aborted, and does not lose the next line', async () => {
    const queue = createLineQueue()
    const controller = new AbortController()
    const pending = queue.read(controller.signal)
    controller.abort()
    await expect(pending).rejects.toMatchObject({ code: 'cancelled' })
    queue.push('kept')
    expect(await queue.read()).toBe('kept')
  })

  it('rejects at once when the signal is already aborted', async () => {
    const queue = createLineQueue()
    queue.push('x')
    await expect(queue.read(AbortSignal.abort())).rejects.toMatchObject({ code: 'cancelled' })
    expect(await queue.read()).toBe('x')
  })
})
