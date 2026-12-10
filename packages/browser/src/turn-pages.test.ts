import { afterEach, describe, expect, it, vi } from 'vitest'
import type { BrowserPage } from './page.js'
import { createTurnPages } from './turn-pages.js'

afterEach(() => {
  vi.useRealTimers()
})

function fakePage(id: string): BrowserPage & { closed: () => number } {
  let closed = 0
  return {
    targetId: id,
    url: () => `https://${id}.test/`,
    closed: () => closed,
    close: () => {
      closed += 1
      return Promise.resolve()
    },
  } as unknown as BrowserPage & { closed: () => number }
}

describe('createTurnPages', () => {
  it('gives each turn its own page and reuses it within the turn', async () => {
    const pages = createTurnPages({ idleMs: 60_000 })
    let made = 0
    const open = () => Promise.resolve(fakePage(`p${String((made += 1))}`))
    const a = await pages.get('turn-a', open)
    expect(await pages.get('turn-a', open)).toBe(a)
    const b = await pages.get('turn-b', open)
    expect(b).not.toBe(a)
    expect(pages.current('turn-a')).toBe(a)
    expect(pages.current('turn-c')).toBeUndefined()
    await pages.endAll()
  })

  it('closes a turn page when the turn ends, and forgets its approvals', async () => {
    const pages = createTurnPages({ idleMs: 60_000 })
    const page = fakePage('p')
    await pages.get('t', () => Promise.resolve(page))
    pages.offer('t', 'call-1', { method: 'POST', host: 'shop.test' })
    pages.offer('t', 'call-2', undefined)
    await pages.end('t')
    await pages.end('t')
    expect(page.closed()).toBe(1)
    expect(pages.current('t')).toBeUndefined()
    expect(pages.takeOffer('t', 'call-1')).toBeUndefined()
  })

  it('hands an approval to exactly the call it was made for, once', () => {
    const pages = createTurnPages({ idleMs: 60_000 })
    pages.offer('t', 'call-1', { method: 'POST', host: 'shop.test' })
    expect(pages.takeOffer('t2', 'call-1')).toBeUndefined()
    expect(pages.takeOffer('t', 'call-2')).toBeUndefined()
    expect(pages.takeOffer('t', 'call-1')).toEqual({ method: 'POST', host: 'shop.test' })
    expect(pages.takeOffer('t', 'call-1')).toBeUndefined()
  })

  it('closes a page left idle, and forgets a page that failed to open', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const pages = createTurnPages({ idleMs: 1_000 })
    const page = fakePage('p')
    await pages.get('t', () => Promise.resolve(page))
    await vi.advanceTimersByTimeAsync(1_001)
    expect(page.closed()).toBe(1)
    await expect(pages.get('bad', () => Promise.reject(new Error('no')))).rejects.toThrow('no')
    const again = fakePage('q')
    expect(await pages.get('bad', () => Promise.resolve(again))).toBe(again)
    pages.forget()
    expect(pages.current('bad')).toBeUndefined()
  })
})
