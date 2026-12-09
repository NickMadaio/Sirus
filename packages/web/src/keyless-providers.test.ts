import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { createExaProvider } from './exa.js'
import { createHostLimiter } from './host-limiter.js'
import { createDdgInstantProvider } from './ddg-instant.js'
import { createTavilyKeylessProvider, KEYLESS_COOLDOWN_MS } from './tavily-keyless.js'
import { createWikipediaProvider, plainSnippet } from './wikipedia.js'
import { SIRUS_REPO_URL, sirusUserAgent } from './user-agent.js'
import { fakeClock } from './__fixtures__/fake-fetch.js'
import type { FetchFn } from './types.js'

interface Call {
  readonly url: string
  readonly init: RequestInit | undefined
}

/** A fetch that answers every request with one canned response and records what was asked. */
function canned(status: number, body: unknown): { fetch: FetchFn; calls: Call[] } {
  const calls: Call[] = []
  const fetch: FetchFn = (url, init) => {
    calls.push({ url, init })
    return Promise.resolve(new Response(JSON.stringify(body), { status }))
  }
  return { fetch, calls }
}

const headerOf = (call: Call | undefined, name: string): string | undefined =>
  (call?.init?.headers as Record<string, string> | undefined)?.[name]

describe('tavily keyless', () => {
  const rows = {
    results: [{ title: 'A', url: 'https://a.test/', content: 'about a', published_date: null }],
  }

  it('sends the keyless header and no key, and maps the rows', async () => {
    const { fetch, calls } = canned(200, rows)
    const results = await createTavilyKeylessProvider({ fetch }).search('q', {
      limit: 3,
      timeRange: 'week',
    })
    expect(results).toEqual([
      { title: 'A', url: 'https://a.test/', snippet: 'about a', engine: 'tavily-keyless' },
    ])
    expect(calls[0]?.url).toBe('https://api.tavily.com/search')
    expect(headerOf(calls[0], 'X-Tavily-Access-Mode')).toBe('keyless')
    expect(headerOf(calls[0], 'Authorization')).toBeUndefined()
    expect(JSON.parse(calls[0]?.init?.body as string)).toEqual({
      query: 'q',
      max_results: 3,
      time_range: 'week',
    })
  })

  it('backs off after a 429 and asks again once the cooldown passes', async () => {
    const clock = fakeClock(1000)
    let status = 429
    const calls: string[] = []
    const fetch: FetchFn = (url) => {
      calls.push(url)
      return Promise.resolve(new Response(JSON.stringify(rows), { status }))
    }
    const provider = createTavilyKeylessProvider({ fetch, clock })
    await expect(provider.search('q', { limit: 1 })).rejects.toThrow(/HTTP 429/)
    await expect(provider.search('q', { limit: 1 })).rejects.toThrow(/rate limited/)
    expect(calls).toHaveLength(1)
    await clock.sleep(KEYLESS_COOLDOWN_MS)
    status = 200
    expect(await provider.search('q', { limit: 1 })).toHaveLength(1)
  })

  it('rejects an answer that is not search results', async () => {
    const { fetch } = canned(200, { message: 'slow down, here is how to continue' })
    await expect(createTavilyKeylessProvider({ fetch }).search('q', { limit: 1 })).rejects.toThrow(
      /unexpected/,
    )
  })
})

describe('exa', () => {
  it('posts the key and maps highlights, falling back to text', async () => {
    const { fetch, calls } = canned(200, {
      results: [
        {
          title: 'T',
          url: 'https://e.test/1',
          highlights: ['one', 'two'],
          publishedDate: '2026-01-01',
        },
        { title: null, url: 'https://e.test/2', text: 'plain text' },
      ],
    })
    const provider = createExaProvider({ apiKey: 'k', fetch, now: () => 86_400_000 * 10 })
    const results = await provider.search('q', { limit: 2, timeRange: 'day' })
    expect(results).toEqual([
      {
        title: 'T',
        url: 'https://e.test/1',
        snippet: 'one two',
        engine: 'exa',
        publishedAt: '2026-01-01',
      },
      { title: 'https://e.test/2', url: 'https://e.test/2', snippet: 'plain text', engine: 'exa' },
    ])
    expect(headerOf(calls[0], 'x-api-key')).toBe('k')
    const sent = JSON.parse(calls[0]?.init?.body as string) as Record<string, unknown>
    expect(sent).toMatchObject({ query: 'q', numResults: 2 })
    expect(sent.startPublishedDate).toBe(new Date(86_400_000 * 9).toISOString())
  })

  it('needs a key and rejects a bad answer', async () => {
    const { fetch } = canned(200, { nope: true })
    expect(() => createExaProvider({ apiKey: ' ', fetch })).toThrow(/needs an API key/)
    await expect(
      createExaProvider({ apiKey: 'k', fetch }).search('q', { limit: 1 }),
    ).rejects.toThrow(/unexpected/)
  })
})

describe('wikipedia', () => {
  const limiter = createHostLimiter({ clock: fakeClock() })
  const body = {
    query: {
      search: [
        {
          title: 'Ollama (software)',
          snippet: 'An <span class="searchmatch">Ollama</span> &quot;tool&quot; &amp; more',
        },
      ],
    },
  }

  it('identifies itself, builds the article link and marks the result reference-only', async () => {
    const { fetch, calls } = canned(200, body)
    const userAgent = sirusUserAgent('1.2.3')
    const results = await createWikipediaProvider({ fetch, userAgent, limiter }).search('ollama', {
      limit: 2,
    })
    expect(results).toEqual([
      {
        title: 'Ollama (software)',
        url: 'https://en.wikipedia.org/wiki/Ollama_(software)',
        snippet: 'An Ollama "tool" & more',
        engine: 'wikipedia',
        referenceOnly: true,
      },
    ])
    expect(headerOf(calls[0], 'User-Agent')).toBe(userAgent)
    expect(calls[0]?.url).toContain('srsearch=ollama')
  })

  it('answers empty when there is no query block, and rejects odd shapes', async () => {
    const userAgent = 'x'
    const none = canned(200, {})
    expect(
      await createWikipediaProvider({ fetch: none.fetch, userAgent, limiter }).search('q', {
        limit: 1,
      }),
    ).toEqual([])
    const odd = canned(200, { query: { search: 5 } })
    await expect(
      createWikipediaProvider({ fetch: odd.fetch, userAgent, limiter }).search('q', { limit: 1 }),
    ).rejects.toThrow(/unexpected/)
    expect(plainSnippet('a &lt;b&gt; &#039;c&#039;')).toBe("a <b> 'c'")
  })
})

describe('ddg instant answer', () => {
  const limiter = createHostLimiter({ clock: fakeClock() })
  const answer = {
    Heading: 'Ollama',
    AbstractText: 'Ollama runs models locally.',
    AbstractURL: 'https://en.wikipedia.org/wiki/Ollama',
    RelatedTopics: [
      { FirstURL: 'https://duckduckgo.com/Generative_AI', Text: 'Generative AI - A subfield.' },
      {
        Name: 'See also',
        Topics: [{ FirstURL: 'https://duckduckgo.com/Llama', Text: 'Llama - an animal' }],
      },
      { FirstURL: 'javascript:1', Text: 'bad' },
    ],
  }

  it('turns the abstract and related topics into reference results', async () => {
    const { fetch, calls } = canned(200, answer)
    const results = await createDdgInstantProvider({ fetch, userAgent: 'ua', limiter }).search(
      'ollama',
      { limit: 5 },
    )
    expect(results.map((r) => r.title)).toEqual(['Ollama', 'Generative AI', 'Llama'])
    expect(results.every((r) => r.referenceOnly === true)).toBe(true)
    const url = new URL(calls[0]?.url ?? '')
    expect(url.host).toBe('api.duckduckgo.com')
    expect(url.searchParams.get('format')).toBe('json')
  })

  it('answers empty for no abstract, honours the limit, and rejects a non-answer', async () => {
    const empty = canned(200, { Heading: '', AbstractText: '' })
    expect(
      await createDdgInstantProvider({ fetch: empty.fetch, userAgent: 'ua', limiter }).search('q', {
        limit: 3,
      }),
    ).toEqual([])
    const full = canned(200, answer)
    expect(
      await createDdgInstantProvider({ fetch: full.fetch, userAgent: 'ua', limiter }).search('q', {
        limit: 1,
      }),
    ).toHaveLength(1)
    const bad = canned(200, { RelatedTopics: 'x' })
    await expect(
      createDdgInstantProvider({ fetch: bad.fetch, userAgent: 'ua', limiter }).search('q', {
        limit: 1,
      }),
    ).rejects.toThrow(/unexpected/)
  })
})

describe('the user agent', () => {
  it('names the product and its public page, and matches package.json', () => {
    expect(sirusUserAgent('0.1.0')).toBe(`SIRUS/0.1.0 (+${SIRUS_REPO_URL})`)
    const root = new URL('../../../package.json', import.meta.url)
    const pkg = JSON.parse(readFileSync(root, 'utf8')) as { repository: { url: string } }
    expect(pkg.repository.url).toBe(SIRUS_REPO_URL)
  })
})
