import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { duckDuckGoWebAdapter } from './ddg-web-adapter.js'
import { createBrowserSearchProvider, CHALLENGE_BACKOFF_MS } from './browser-search.js'
import { createSearchLimits } from './search-state.js'
import { createTavilyKeylessProvider, KEYLESS_COOLDOWN_MS } from './tavily-keyless.js'
import { CHALLENGE_HTML, DDG_RESULTS_HTML } from './__fixtures__/ddg-results.js'
import { fakeClock } from './__fixtures__/fake-fetch.js'
import type { FetchFn } from './types.js'

let dir: string
let file: string
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'sirus-state-'))
  file = join(dir, 'nested', 'search-state.json')
})
afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

const browserWith = (html: string, limits: ReturnType<typeof createSearchLimits>, now: number) =>
  createBrowserSearchProvider({
    adapter: duckDuckGoWebAdapter,
    render: () => Promise.resolve(html),
    available: () => true,
    clock: fakeClock(now),
    limits: limits.browser,
    minIntervalMs: 0,
    dailyCap: 2,
  })

describe('search limits', () => {
  it('start empty with no file, and a missing parent folder is made on the first write', async () => {
    const limits = createSearchLimits({ file })
    expect(limits.browser.get()).toBeUndefined()
    expect(limits.tavilyCoolUntil.get()).toBe(0)
    limits.tavilyCoolUntil.set(5)
    expect(JSON.parse(await readFile(file, 'utf8'))).toMatchObject({ tavily: { coolUntil: 5 } })
  })

  it('keep the daily count across a restart, so a new server cannot reset it', async () => {
    const first = createSearchLimits({ file })
    const provider = browserWith(DDG_RESULTS_HTML, first, 1000)
    await provider.search('a', { limit: 1 })
    await provider.search('b', { limit: 1 })
    const second = createSearchLimits({ file })
    const again = browserWith(DDG_RESULTS_HTML, second, 2000)
    await expect(again.search('c', { limit: 1 })).rejects.toThrow(/daily limit/)
  })

  it('keep a bot-check block across a restart', async () => {
    const first = createSearchLimits({ file })
    await expect(
      browserWith(CHALLENGE_HTML, first, 1000).search('a', { limit: 1 }),
    ).rejects.toThrow(/bot check/)
    const second = createSearchLimits({ file })
    await expect(
      browserWith(DDG_RESULTS_HTML, second, 5000).search('b', { limit: 1 }),
    ).rejects.toThrow(/not trying again/)
  })

  it('are shared by two providers made from the same limits, as after a core rebuild', async () => {
    const limits = createSearchLimits({})
    await browserWith(DDG_RESULTS_HTML, limits, 1000).search('a', { limit: 1 })
    await browserWith(DDG_RESULTS_HTML, limits, 1000).search('b', { limit: 1 })
    await expect(
      browserWith(DDG_RESULTS_HTML, limits, 1000).search('c', { limit: 1 }),
    ).rejects.toThrow(/daily limit/)
  })

  it('keep the Tavily cooldown across a restart', async () => {
    const clock = fakeClock(1000)
    const fetch: FetchFn = () => Promise.resolve(new Response('{}', { status: 429 }))
    const first = createTavilyKeylessProvider({
      fetch,
      clock,
      cooldown: createSearchLimits({ file }).tavilyCoolUntil,
    })
    await expect(first.search('q', { limit: 1 })).rejects.toThrow(/429/)
    const calls: string[] = []
    const counting: FetchFn = (url) => {
      calls.push(url)
      return Promise.resolve(new Response('{}', { status: 429 }))
    }
    const second = createTavilyKeylessProvider({
      fetch: counting,
      clock,
      cooldown: createSearchLimits({ file }).tavilyCoolUntil,
    })
    await expect(second.search('q', { limit: 1 })).rejects.toThrow(/rate limited/)
    expect(calls).toEqual([])
    await clock.sleep(KEYLESS_COOLDOWN_MS)
    await expect(second.search('q', { limit: 1 })).rejects.toThrow(/429/)
  })

  it('write atomically, leaving no temporary files behind', async () => {
    const limits = createSearchLimits({ file })
    limits.tavilyCoolUntil.set(1)
    limits.tavilyCoolUntil.set(2)
    expect(await readdir(join(dir, 'nested'))).toEqual(['search-state.json'])
  })

  it('ignore a damaged or hostile file and cap a block set far in the future', async () => {
    await writeFile(join(dir, 'bad.json'), '{not json')
    expect(createSearchLimits({ file: join(dir, 'bad.json') }).tavilyCoolUntil.get()).toBe(0)
    await writeFile(join(dir, 'odd.json'), JSON.stringify({ tavily: { coolUntil: 'soon' } }))
    expect(createSearchLimits({ file: join(dir, 'odd.json') }).tavilyCoolUntil.get()).toBe(0)
    const far = { browser: { blockedUntil: 9e15, windowStartedAt: 0, count: 0 } }
    await writeFile(join(dir, 'far.json'), JSON.stringify(far))
    const limits = createSearchLimits({ file: join(dir, 'far.json'), clock: fakeClock(1000) })
    expect(limits.browser.get()?.blockedUntil).toBe(1000 + CHALLENGE_BACKOFF_MS)
  })

  it('swallow a write failure instead of failing the search', () => {
    const limits = createSearchLimits({ file: join(dir, 'x', '\0bad') })
    expect(() => {
      limits.tavilyCoolUntil.set(1)
    }).not.toThrow()
    expect(limits.tavilyCoolUntil.get()).toBe(1)
  })
})
