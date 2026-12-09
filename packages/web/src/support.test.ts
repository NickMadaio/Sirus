import { describe, expect, it } from 'vitest'
import { chunkMarkdown } from './chunk.js'
import { createHostLimiter } from './host-limiter.js'
import { createNegativeCache } from './negative-cache.js'
import { scoreChunks, selectChunks, tokenize } from './rank.js'
import { createRobotsChecker, isPathAllowed, parseRobots } from './robots.js'
import { ROBOTS_TXT } from './__fixtures__/pages.js'
import { fakeClock } from './__fixtures__/fake-fetch.js'

describe('negative cache', () => {
  it('remembers bad verdicts until the TTL, ignores ok, normalizes URLs', () => {
    const clock = fakeClock(1000)
    const cache = createNegativeCache({ ttlMs: 500, clock })
    cache.set('https://a.com/x?utm_source=q#f', 'paywall')
    cache.set('https://a.com/ok', 'ok')
    expect(cache.get('https://a.com/x')).toBe('paywall')
    expect(cache.get('https://a.com/ok')).toBeUndefined()
    expect(cache.size).toBe(1)
    void clock.sleep(501)
    expect(cache.get('https://a.com/x')).toBeUndefined()
    expect(cache.size).toBe(0)
  })
})

describe('chunking and ranking', () => {
  const doc = [
    '# Title',
    'intro text',
    '## Apples',
    'apples are red fruit. '.repeat(120),
    '## Bananas',
    'bananas are yellow and curved. '.repeat(120),
    '## Code',
    '```',
    '# not a heading',
    '```',
    'tail',
  ].join('\n')

  it('splits by headings near the token target and keeps fenced # lines', () => {
    const chunks = chunkMarkdown(doc, 400)
    expect(chunks.length).toBeGreaterThan(2)
    expect(chunks.every((c) => c.text.length <= 1600)).toBe(true)
    expect(chunks.map((c) => c.index)).toEqual(chunks.map((_, i) => i))
    expect(chunks.find((c) => c.text.includes('# not a heading'))?.heading).toBe('Code')
  })

  it('merges small sections and hard-splits giant paragraphs', () => {
    expect(chunkMarkdown('# A\nx\n# B\ny')).toHaveLength(1)
    const big = chunkMarkdown('z'.repeat(5000), 400)
    expect(big.length).toBe(4)
    expect(chunkMarkdown('')).toEqual([])
  })

  it('ranks by BM25 term overlap', () => {
    const chunks = chunkMarkdown(doc, 400)
    const scored = scoreChunks(chunks, 'what colour are bananas')
    const best = [...scored].sort((a, b) => b.score - a.score)[0]
    expect(best?.chunk.text).toContain('bananas')
    expect(tokenize('The Quick, brown fox!')).toEqual(['quick', 'brown', 'fox'])
  })

  it('selects within a budget in document order, with a cut and an omitted count', () => {
    const chunks = chunkMarkdown(doc, 400)
    const picked = selectChunks(chunks, 'bananas', 2500)
    expect(picked.chunks.some((c) => c.text.includes('bananas'))).toBe(true)
    expect(picked.chunks.reduce((n, c) => n + c.text.length, 0)).toBeLessThanOrEqual(2600)
    expect(picked.omitted).toBe(chunks.length - picked.chunks.length)
    const tiny = selectChunks(chunks, 'bananas', 100)
    expect(tiny.chunks).toHaveLength(1)
    expect(tiny.chunks[0]?.text).toContain('[cut')
    const noQuery = selectChunks(chunks, undefined, 100000)
    expect(noQuery.chunks).toHaveLength(chunks.length)
    expect(selectChunks(chunks, 'zzzz', 100000).chunks.map((c) => c.index)).toEqual(
      chunks.map((c) => c.index),
    )
  })
})

describe('robots', () => {
  const rules = parseRobots(ROBOTS_TXT)

  it('reads the * group only and applies longest match with Allow winning ties', () => {
    expect(rules.disallow).toEqual(['/private/', '/*.json$'])
    expect(isPathAllowed(rules, '/public')).toBe(true)
    expect(isPathAllowed(rules, '/private/secret')).toBe(false)
    expect(isPathAllowed(rules, '/private/open')).toBe(true)
    expect(isPathAllowed(rules, '/data.json')).toBe(false)
    expect(isPathAllowed(rules, '/data.json5')).toBe(true)
  })

  it('handles stacked user agents, comments and empty Disallow', () => {
    const parsed = parseRobots('User-agent: bot\nUser-agent: *\nDisallow: /x # c\nDisallow:\n')
    expect(parsed.disallow).toEqual(['/x'])
  })

  it('fetches once per host, caches, and expires', async () => {
    const clock = fakeClock()
    const fetched: string[] = []
    const checker = createRobotsChecker({
      clock,
      ttlMs: 1000,
      fetchRobots: (url) => {
        fetched.push(url)
        return Promise.resolve({ status: 200, text: ROBOTS_TXT })
      },
    })
    expect(await checker.allowed('https://a.com/private/x')).toBe(false)
    expect(await checker.allowed('https://a.com/ok?q=1')).toBe(true)
    expect(fetched).toEqual(['https://a.com/robots.txt'])
    await checker.allowed('https://b.com/ok')
    expect(fetched).toHaveLength(2)
    void clock.sleep(1001)
    await checker.allowed('https://a.com/ok')
    expect(fetched).toHaveLength(3)
  })

  it('allows on 404 and network errors, and can be switched off', async () => {
    const missing = createRobotsChecker({
      fetchRobots: () => Promise.resolve({ status: 404, text: 'x' }),
    })
    expect(await missing.allowed('https://a.com/private/x')).toBe(true)
    const broken = createRobotsChecker({ fetchRobots: () => Promise.reject(new Error('down')) })
    expect(await broken.allowed('https://a.com/private/x')).toBe(true)
    let called = false
    const off = createRobotsChecker({
      enabled: false,
      fetchRobots: () => {
        called = true
        return Promise.resolve({ status: 200, text: ROBOTS_TXT })
      },
    })
    expect(await off.allowed('https://a.com/private/x')).toBe(true)
    expect(called).toBe(false)
  })
})

describe('host limiter', () => {
  it('spaces requests to one host by the interval and runs hosts independently', async () => {
    const clock = fakeClock()
    const limiter = createHostLimiter({ clock })
    const starts: number[] = []
    const job = (host: string) => limiter.run(host, () => Promise.resolve(starts.push(clock.now())))
    await Promise.all([job('a'), job('a'), job('a'), job('b')])
    expect(starts).toEqual([0, 0, 1000, 2000])
    expect(clock.sleeps).toEqual([1000, 1000])
  })

  it('never has two in flight for one host and survives task failures', async () => {
    const limiter = createHostLimiter({ minIntervalMs: 0, clock: fakeClock() })
    let active = 0
    let peak = 0
    const task = async (fail: boolean) => {
      active += 1
      peak = Math.max(peak, active)
      await Promise.resolve()
      active -= 1
      if (fail) throw new Error('x')
      return 'ok'
    }
    const results = await Promise.allSettled([
      limiter.run('h', () => task(true)),
      limiter.run('h', () => task(false)),
      limiter.run('h', () => task(false)),
    ])
    expect(results.map((r) => r.status)).toEqual(['rejected', 'fulfilled', 'fulfilled'])
    expect(peak).toBe(1)
  })

  it('uses the system clock by default', async () => {
    const limiter = createHostLimiter({ minIntervalMs: 1 })
    expect(await limiter.run('h', () => Promise.resolve(1))).toBe(1)
    expect(await limiter.run('h', () => Promise.resolve(2))).toBe(2)
  })
})
