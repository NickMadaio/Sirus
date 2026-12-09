import { describe, expect, it } from 'vitest'
import { createEventFeed } from './feed.js'

describe('event feed', () => {
  it('lets readers start late, read twice, and wait for more', async () => {
    const feed = createEventFeed<number>()
    feed.push(1)
    const read = async (): Promise<number[]> => {
      const seen: number[] = []
      for await (const n of feed.iterable) seen.push(n)
      return seen
    }
    const early = read()
    feed.push(2)
    feed.end()
    expect(await early).toEqual([1, 2])
    expect(await read()).toEqual([1, 2])
  })
})
