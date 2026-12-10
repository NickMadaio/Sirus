import { describe, expect, it } from 'vitest'
import { withTimeout } from './with-timeout.js'

describe('withTimeout', () => {
  it('gives the value when it is in time', async () => {
    expect(await withTimeout(Promise.resolve(7), 50)).toBe(7)
  })
  it('gives undefined when it is late', async () => {
    const slow = new Promise<number>((resolve) => {
      setTimeout(() => {
        resolve(1)
      }, 200)
    })
    expect(await withTimeout(slow, 10)).toBeUndefined()
  })
  it('passes a rejection on', async () => {
    await expect(withTimeout(Promise.reject(new Error('no')), 50)).rejects.toThrow('no')
  })
})
