import { describe, expect, it } from 'vitest'
import {
  fakeClock,
  fakeFetch,
  NOW,
  recordedHandler,
  status,
  webSearchSpy,
  type Call,
  type Routes,
} from './__fixtures__/fixtures.js'
import { createSocialSearch, type SocialConfig } from './search.js'
import type { SocialItem } from './types.js'

const QUERY = 'local llm tool calling'

function build(routes: Routes = {}, config: Partial<SocialConfig> = {}) {
  const clock = fakeClock()
  const net = fakeFetch(clock, recordedHandler(routes))
  const spy = webSearchSpy()
  const social = createSocialSearch({
    fetch: net.fetch,
    webSearch: spy.webSearch,
    clock,
    ...config,
  })
  return { social, net, spy, clock }
}

function allItems(result: Awaited<ReturnType<ReturnType<typeof build>['social']['search']>>) {
  return result.clusters.flatMap((c) => c.items.map((s) => s.item))
}

describe('acceptance 1: clustered, sourced threads from 2+ platforms with no keys', () => {
  it('answers "what are people saying about X" from HN, Reddit and YouTube', async () => {
    const { social } = build()
    const result = await social.search(QUERY, { since: new Date(NOW - 30 * 86_400_000) })
    const items = allItems(result)
    const platforms = new Set(items.map((i) => i.source))
    expect(platforms.size).toBeGreaterThanOrEqual(2)
    expect([...platforms].sort()).toEqual(['hn', 'reddit', 'youtube'])
    expect(items.every((i) => /^https?:\/\//.test(i.url) && /^https?:\/\//.test(i.threadUrl))).toBe(
      true,
    )
    expect(result.clusters.length).toBeGreaterThan(0)
    expect(result.reports.map((r) => [r.source, r.status])).toEqual([
      ['hn', 'ok'],
      ['reddit', 'ok'],
      ['youtube', 'ok'],
    ])
    expect(result.clusters.every((c) => c.label !== '')).toBe(true)
  })

  it('puts the same article shared on HN and Reddit into one theme that spans both', async () => {
    const { social } = build()
    const result = await social.search(QUERY)
    const shared = result.clusters.find(
      (c) => c.sources.includes('hn') && c.sources.includes('reddit'),
    )
    expect(shared).toBeDefined()
    const urls = shared?.items.map((s) => s.item.url)
    expect(
      urls?.filter((u) => u.startsWith('https://example.com/local-llm-tool-calling')),
    ).toHaveLength(2)
  })

  it('drops near-duplicate HN reposts and the irrelevant story is ranked last', async () => {
    const { social } = build()
    const items = allItems(await social.search(QUERY))
    const hn = items.filter((i) => i.source === 'hn')
    expect(hn.map((i) => i.id)).not.toContain('41000003')
    const ordered = (await social.search(QUERY)).clusters.flatMap((c) => c.items)
    expect(ordered.at(-1)?.item.id).not.toBe('41000001')
  })

  it('reports a failing source and still answers from the others', async () => {
    const { social } = build({ hn: status(500) })
    const result = await social.search(QUERY)
    expect(result.reports.find((r) => r.source === 'hn')).toMatchObject({ status: 'failed' })
    expect(allItems(result).length).toBeGreaterThan(0)
  })

  it('works without a web search: Reddit via JSON, YouTube fails cleanly', async () => {
    const clock = fakeClock()
    const net = fakeFetch(clock, recordedHandler())
    const result = await createSocialSearch({ fetch: net.fetch, clock }).search(QUERY)
    expect(result.reports.find((r) => r.source === 'youtube')?.status).toBe('failed')
    expect(result.reports.find((r) => r.source === 'reddit')?.status).toBe('ok')
  })

  it('caps the requests one query may spend', async () => {
    const { social, net, spy } = build({}, { maxRequestsPerQuery: 3 })
    const result = await social.search(QUERY)
    expect(result.requests).toBe(3)
    expect(net.calls.length + spy.queries.length).toBe(3)
  })
})

function gaps(calls: readonly Call[], host: string): readonly number[] {
  const times = calls.filter((c) => new URL(c.url).hostname.endsWith(host)).map((c) => c.at)
  return times.slice(1).map((t, i) => t - (times[i] ?? 0))
}

describe('acceptance 2: throttling keeps each source inside its limits', () => {
  it('spaces HN by 1 s, Reddit by 2 s and YouTube by 1 s across repeated queries', async () => {
    const { social, net } = build({ redditJson: status(429) })
    await social.search(QUERY)
    await social.search('another tool calling question')
    await social.search('a third one about local models')
    const hn = gaps(net.calls, 'algolia.com')
    const reddit = gaps(net.calls, 'reddit.com')
    const youtube = gaps(net.calls, 'youtube.com')
    expect(hn.length).toBeGreaterThanOrEqual(2)
    expect(reddit.length).toBeGreaterThanOrEqual(5)
    expect(youtube.length).toBeGreaterThanOrEqual(5)
    expect(Math.min(...hn)).toBeGreaterThanOrEqual(1000)
    expect(Math.min(...reddit)).toBeGreaterThanOrEqual(2000)
    expect(Math.min(...youtube)).toBeGreaterThanOrEqual(1000)
  })

  it('never has the 429 fallthrough hit Reddit twice inside 2 s', async () => {
    const { social, net } = build({ redditJson: status(429) })
    await social.search(QUERY, { sources: ['reddit'] })
    expect(net.urls().map((u) => u.split('?')[0])).toEqual([
      'https://www.reddit.com/search.json',
      'https://www.reddit.com/search.rss',
    ])
    expect(gaps(net.calls, 'reddit.com')).toEqual([2000])
  })
})

describe('acceptance 3: X is opt-in', () => {
  const touchesX = (url: string) => /(^|[/.])(x|twitter)\.com/.test(url)

  it('with X on, an X question returns a sourced X post through the site: fallback', async () => {
    const { social, net, spy } = build({}, { x: { enabled: true } })
    const result = await social.search('what is X saying about local llm tool calling', {
      sources: ['x'],
    })
    const posts = allItems(result)
    expect(posts.length).toBeGreaterThanOrEqual(1)
    expect(posts[0]).toMatchObject({ source: 'x' })
    expect(posts[0]?.url).toMatch(/^https:\/\/(x|twitter)\.com\/\w+\/status\/\d+/)
    expect(spy.queries[0]).toMatch(/^site:x\.com /)
    expect(net.urls().some(touchesX)).toBe(false)
  })

  it('adds X to the default sources only when enabled', () => {
    expect(build().social.defaultSources()).toEqual(['hn', 'reddit', 'youtube'])
    expect(build({}, { x: { enabled: true } }).social.defaultSources()).toContain('x')
    expect(build({}, { x: { enabled: false } }).social.defaultSources()).not.toContain('x')
  })

  it('with X off, x.com and twitter.com are never contacted, even when asked for', async () => {
    const { social, net, spy } = build()
    await social.search(QUERY)
    const asked = await social.search('tweets about tool calling', { sources: ['x', 'hn'] })
    expect(net.urls().some(touchesX)).toBe(false)
    expect(spy.queries.some((q) => /x\.com|twitter/i.test(q))).toBe(false)
    expect(asked.reports.find((r) => r.source === 'x')).toMatchObject({
      status: 'disabled',
      requests: 0,
    })
    expect(allItems(asked).some((i: SocialItem) => i.source === 'x')).toBe(false)
  })

  it('ignores an x.com hit from the search engine when X is off', async () => {
    const { social } = build(
      {},
      {
        webSearch: () =>
          Promise.resolve([
            { title: 't', url: 'https://x.com/a/status/9', snippet: 'tool calling' },
          ]),
      },
    )
    const result = await social.search(QUERY, { sources: ['reddit', 'youtube'] })
    expect(allItems(result).some((i) => i.url.includes('x.com'))).toBe(false)
  })
})

describe('relevance floor', () => {
  it('drops hits that share no term with the query', async () => {
    const { social } = build()
    const items = allItems(await social.search(QUERY, { sources: ['hn'] }))
    expect(items.map((i) => i.id)).not.toContain('41000005')
  })
})
