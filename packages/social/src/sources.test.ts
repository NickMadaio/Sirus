import { describe, expect, it } from 'vitest'
import {
  fakeClock,
  fakeFetch,
  NOW,
  ok,
  recordedHandler,
  status,
  webSearchSpy,
  type Handler,
} from './__fixtures__/fixtures.js'
import { createHnSource, searchUrl } from './hn.js'
import { createBudget } from './limiter.js'
import { createRedditSource, timeWindow } from './reddit.js'
import { createTransportFactory, USER_AGENT, type Transport } from './transport.js'
import type { SocialSource, SourceId } from './types.js'
import { createXSource } from './x.js'
import { createYoutubeSource } from './youtube.js'

const DAY = 86_400_000

function setup(
  id: SourceId,
  handler: Handler,
  options: { x?: boolean; maxRequests?: number } = {},
) {
  const clock = fakeClock()
  const net = fakeFetch(clock, handler)
  const spy = webSearchSpy()
  const factory = createTransportFactory({
    fetch: net.fetch,
    clock,
    webSearch: spy.webSearch,
    xEnabled: options.x ?? false,
  })
  const transport = factory.create(id, createBudget(options.maxRequests ?? 20))
  return { transport, net, spy, clock }
}

const query = { limit: 8 }

function hn(transport: Transport): SocialSource {
  return createHnSource(transport)
}

describe('hn source', () => {
  it('maps stories, keeps null urls pointing at the thread, and sends since as a numeric filter', async () => {
    const { transport, net } = setup('hn', recordedHandler())
    const since = new Date(NOW - 30 * DAY)
    const items = await hn(transport).search('local llm tool calling', { limit: 8, since })
    const url = new URL(net.calls[0]?.url ?? '')
    expect(url.hostname).toBe('hn.algolia.com')
    expect(url.searchParams.get('tags')).toBe('story')
    expect(url.searchParams.get('numericFilters')).toBe(
      `created_at_i>${Math.floor(since.getTime() / 1000)}`,
    )
    expect(items).toHaveLength(5)
    expect(items[0]).toMatchObject({
      source: 'hn',
      id: '41000001',
      score: 412,
      comments: 187,
      url: 'https://example.com/local-llm-tool-calling',
      threadUrl: 'https://news.ycombinator.com/item?id=41000001',
    })
    expect(items[1]).toMatchObject({ url: 'https://news.ycombinator.com/item?id=41000002' })
    expect(items[1]?.text).toContain('Ollama')
    expect(net.calls[0]?.headers['User-Agent']).toBe(USER_AGENT)
    expect(USER_AGENT).toMatch(/^SIRUS/)
  })

  it('adds comments when there are few stories', async () => {
    const few = JSON.stringify({ hits: [{ objectID: '1', title: 'One story', author: 'a' }] })
    const { transport, net } = setup('hn', recordedHandler({ hn: ok(few) }))
    const items = await hn(transport).search('q', query)
    expect(net.urls()[1]).toContain('tags=comment')
    expect(items.map((i) => i.via)).toEqual(['algolia', 'algolia-comment'])
    expect(items[1]).toMatchObject({
      title: 'Ask HN: Which local model is best for tool calling?',
      text: expect.stringContaining('qwen') as unknown,
    })
  })

  it('throws when Algolia errors or returns junk', async () => {
    const down = setup('hn', recordedHandler({ hn: status(503) }))
    await expect(hn(down.transport).search('q', query)).rejects.toThrow('Hacker News')
    const junk = setup('hn', recordedHandler({ hn: ok('{"hits":"no"}') }))
    await expect(hn(junk.transport).search('q', query)).rejects.toThrow('Hacker News')
    const html = setup('hn', recordedHandler({ hn: ok('<html>') }))
    await expect(hn(html.transport).search('q', query)).rejects.toThrow('Hacker News')
  })

  it('builds the url without a filter when since is absent', () => {
    expect(searchUrl('a b', 'story', 5)).toBe(
      'https://hn.algolia.com/api/v1/search?query=a+b&tags=story&hitsPerPage=5',
    )
  })
})

describe('reddit source', () => {
  const now = () => NOW

  it('uses the JSON route first and maps scores and link posts', async () => {
    const { transport, net } = setup('reddit', recordedHandler())
    const items = await createRedditSource(transport, now).search('local llm', {
      limit: 8,
      since: new Date(NOW - 3 * DAY),
    })
    expect(net.urls()).toHaveLength(1)
    expect(net.urls()[0]).toContain('/search.json?')
    expect(net.urls()[0]).toContain('t=week')
    expect(items[0]).toMatchObject({
      score: 640,
      comments: 210,
      url: 'https://example.com/local-llm-tool-calling',
      threadUrl:
        'https://www.reddit.com/r/LocalLLaMA/comments/abc123/local_llm_tool_calling_that_actually_works/',
      via: 'json',
    })
    expect(items[1]?.url).toBe(items[1]?.threadUrl)
  })

  it.each([429, 403])('falls through to RSS on %i', async (code) => {
    const { transport, net } = setup('reddit', recordedHandler({ redditJson: status(code) }))
    const items = await createRedditSource(transport, now).search('tool calling', query)
    expect(net.urls().map((u) => u.includes('.rss'))).toEqual([false, true])
    expect(items.map((i) => i.via)).toEqual(['rss', 'rss'])
  })

  it('falls through JSON and RSS to a site: search', async () => {
    const { transport, spy } = setup(
      'reddit',
      recordedHandler({ redditJson: status(429), redditRss: status(403) }),
    )
    const items = await createRedditSource(transport, now).search('tool calling', query)
    expect(spy.queries).toEqual(['site:reddit.com tool calling'])
    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({
      via: 'search',
      id: 'zzz111',
      title: 'Tool calling with local models',
    })
  })

  it('treats an empty RSS feed and junk JSON as failures', async () => {
    const { transport, spy } = setup(
      'reddit',
      recordedHandler({ redditJson: ok('{"nope":1}'), redditRss: ok('<feed></feed>') }),
    )
    const items = await createRedditSource(transport, now).search('q', query)
    expect(items[0]?.via).toBe('search')
    expect(spy.queries).toHaveLength(1)
  })

  it('keeps an empty but valid JSON answer without falling through', async () => {
    const empty = JSON.stringify({ data: { children: [] } })
    const { transport, net } = setup('reddit', recordedHandler({ redditJson: ok(empty) }))
    await expect(createRedditSource(transport, now).search('q', query)).resolves.toEqual([])
    expect(net.urls()).toHaveLength(1)
  })

  it('throws when every route fails', async () => {
    const { transport } = setup(
      'reddit',
      recordedHandler({ redditJson: status(429), redditRss: status(429) }),
    )
    const dead = { ...transport, webSearch: () => Promise.resolve([]) }
    await expect(createRedditSource(dead, now).search('q', query)).rejects.toThrow('Reddit')
  })

  it('picks the smallest time window that covers since', () => {
    expect(
      [undefined, 0.5, 5, 20, 200, 900].map((d) =>
        timeWindow(d === undefined ? undefined : new Date(NOW - d * DAY), NOW),
      ),
    ).toEqual(['month', 'day', 'week', 'month', 'year', 'all'])
  })
})

describe('youtube source', () => {
  it('finds videos by web search and reads the best caption track', async () => {
    const { transport, net, spy } = setup('youtube', recordedHandler())
    const items = await createYoutubeSource(transport).search('tool calling', query)
    expect(spy.queries).toEqual(['site:youtube.com tool calling'])
    expect(net.urls()).toEqual([
      'https://www.youtube.com/watch?v=vid00000001',
      'https://www.youtube.com/api/timedtext?v=vid00000001&lang=en',
      'https://www.youtube.com/watch?v=vid00000002',
    ])
    expect(items).toHaveLength(2)
    expect(items[0]).toMatchObject({
      source: 'youtube',
      title: 'Local LLM tool calling explained',
      author: 'Dev Channel',
      score: 48213,
      via: 'transcript',
    })
    expect(items[0]?.transcript).toContain('constrained output')
    expect(items[0]?.note).toBeUndefined()
  })

  it('returns the item with a note when there is no caption track', async () => {
    const { transport } = setup('youtube', recordedHandler())
    const items = await createYoutubeSource(transport).search('tool calling', query)
    expect(items[1]).toMatchObject({
      id: 'vid00000002',
      title: 'Silent demo of tool calling',
      via: 'search',
    })
    expect(items[1]?.transcript).toBeUndefined()
    expect(items[1]?.note).toMatch(/Transcript unavailable/)
  })

  it('still returns the item when the caption fetch fails or is empty', async () => {
    for (const transcript of [status(429), ok('<transcript></transcript>')]) {
      const { transport } = setup('youtube', recordedHandler({ transcript }))
      const items = await createYoutubeSource(transport).search('q', query)
      expect(items[0]?.note).toMatch(/unavailable/)
      expect(items[0]?.title).toBe('Local LLM tool calling explained')
    }
  })

  it('returns search-only items when the watch page is blocked', async () => {
    const { transport } = setup('youtube', recordedHandler({ watch: status(429) }))
    const items = await createYoutubeSource(transport).search('q', query)
    expect(items[0]).toMatchObject({
      title: 'Local LLM tool calling explained',
      text: 'A walkthrough.',
    })
    expect(items[0]?.note).toBeDefined()
  })

  it('refuses to fetch a caption url on another host', async () => {
    const evil = ok(
      'ytInitialPlayerResponse = {"captions":{"playerCaptionsTracklistRenderer":{"captionTracks":[{"baseUrl":"http://169.254.169.254/x","languageCode":"en"}]}}};',
    )
    const { transport, net } = setup('youtube', recordedHandler({ watch: evil }))
    await createYoutubeSource(transport).search('q', query)
    expect(net.urls().some((u) => u.includes('169.254'))).toBe(false)
  })

  it('fetches transcripts for only the top few videos', async () => {
    const { transport, net } = setup('youtube', recordedHandler())
    const many = {
      ...transport,
      webSearch: () =>
        Promise.resolve(
          ['a1a1a1', 'b2b2b2', 'c3c3c3', 'd4d4d4', 'e5e5e5'].map((id) => ({
            title: id,
            url: `https://www.youtube.com/watch?v=${id}`,
            snippet: '',
          })),
        ),
    }
    const items = await createYoutubeSource(many).search('q', { limit: 5 })
    expect(items).toHaveLength(5)
    expect(net.urls().filter((u) => u.includes('/watch'))).toHaveLength(3)
  })

  it('throws when web search finds no videos', async () => {
    const { transport } = setup('youtube', recordedHandler())
    const none = { ...transport, webSearch: () => Promise.resolve([]) }
    await expect(createYoutubeSource(none).search('q', query)).rejects.toThrow('No YouTube')
  })
})

describe('x source', () => {
  it('turns status urls into posts and ignores profiles', async () => {
    const { transport, net, spy } = setup('x', recordedHandler(), { x: true })
    const items = await createXSource(transport).search('local llm tool calling', query)
    expect(spy.queries).toEqual(['site:x.com local llm tool calling'])
    expect(net.calls).toHaveLength(0)
    expect(items).toHaveLength(2)
    expect(items[0]).toMatchObject({
      source: 'x',
      id: '1900000000000000001',
      author: 'someone',
      via: 'search',
    })
    expect(items[0]?.text).toContain('qwen')
  })

  it('throws when nothing looks like a post', async () => {
    const { transport } = setup('x', recordedHandler(), { x: true })
    const none = {
      ...transport,
      webSearch: () => Promise.resolve([{ title: 't', url: 'https://x.com/a', snippet: '' }]),
    }
    await expect(createXSource(none).search('q', query)).rejects.toThrow('No X posts')
  })

  it('uses the title when the snippet is empty', async () => {
    const { transport } = setup('x', recordedHandler(), { x: true })
    const bare = {
      ...transport,
      webSearch: () =>
        Promise.resolve([{ title: 'Title only', url: 'https://x.com/a/status/12', snippet: '' }]),
    }
    const items = await createXSource(bare).search('q', query)
    expect(items[0]?.text).toBe('Title only')
  })
})

describe('transport', () => {
  it('blocks x.com and twitter.com unless X is enabled, and counts the budget', async () => {
    const off = setup('hn', recordedHandler())
    expect((await off.transport.get('https://x.com/a')).status).toBe(0)
    expect((await off.transport.get('https://mobile.twitter.com/a')).status).toBe(0)
    expect((await off.transport.get('not a url')).status).toBe(0)
    expect(off.net.calls).toHaveLength(0)
    const on = setup('hn', recordedHandler(), { x: true })
    expect((await on.transport.get('https://x.com/a')).status).toBe(404)
  })

  it('stops at the request cap and reports network errors as status 0', async () => {
    const capped = setup('hn', recordedHandler(), { maxRequests: 1 })
    expect((await capped.transport.get('https://hn.algolia.com/a')).status).toBe(200)
    expect((await capped.transport.get('https://hn.algolia.com/b')).status).toBe(0)
    expect(await capped.transport.webSearch('q', 3)).toEqual([])
    expect(capped.net.calls).toHaveLength(1)
    const clock = fakeClock()
    const boom = createTransportFactory({
      fetch: () => Promise.reject(new Error('offline')),
      clock,
      xEnabled: false,
    }).create('hn', createBudget(3))
    expect((await boom.get('https://hn.algolia.com/a')).status).toBe(0)
    expect(await boom.webSearch('q', 3)).toEqual([])
  })

  it('treats a throwing web search as no results', async () => {
    const t = createTransportFactory({
      fetch: fakeFetch(fakeClock(), () => undefined).fetch,
      clock: fakeClock(),
      xEnabled: false,
      webSearch: () => Promise.reject(new Error('down')),
    }).create('reddit', createBudget(3), new AbortController().signal)
    expect(await t.webSearch('q', 3)).toEqual([])
    expect(t.requests()).toBe(1)
  })
})
