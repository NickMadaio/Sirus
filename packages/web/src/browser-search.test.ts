import { describe, expect, it } from 'vitest'
import { duckDuckGoWebAdapter, unwrapRedirect } from './ddg-web-adapter.js'
import {
  CHALLENGE_BACKOFF_MS,
  createBrowserSearchProvider,
  DAILY_CAP,
  MIN_INTERVAL_MS,
  type RenderFn,
} from './browser-search.js'
import { CHALLENGE_HTML, DDG_RESULTS_HTML } from './__fixtures__/ddg-results.js'
import { fakeClock } from './__fixtures__/fake-fetch.js'

describe('the DuckDuckGo page adapter', () => {
  it('builds the search address with the time range', () => {
    const url = new URL(duckDuckGoWebAdapter.searchUrl('local llm', 'month'))
    expect(url.origin).toBe('https://duckduckgo.com')
    expect(url.searchParams.get('q')).toBe('local llm')
    expect(url.searchParams.get('df')).toBe('m')
    expect(new URL(duckDuckGoWebAdapter.searchUrl('x', undefined)).searchParams.has('df')).toBe(
      false,
    )
  })

  it('reads titles, links and snippets, unwraps redirects and drops ads and bad links', () => {
    const rows = duckDuckGoWebAdapter.parse(DDG_RESULTS_HTML, 10)
    expect(rows).toEqual([
      {
        title: 'HTTP caching - Docs',
        url: 'https://docs.test/caching',
        snippet: 'Caching stores copies of responses.',
        engine: 'duckduckgo-web',
      },
      {
        title: 'All about Vary',
        url: 'https://blog.test/vary',
        snippet: 'The Vary header.',
        engine: 'duckduckgo-web',
      },
      {
        title: 'https://third.test/',
        url: 'https://third.test/',
        snippet: '',
        engine: 'duckduckgo-web',
      },
    ])
    expect(duckDuckGoWebAdapter.parse(DDG_RESULTS_HTML, 1)).toHaveLength(1)
    expect(duckDuckGoWebAdapter.parse('<html></html>', 5)).toEqual([])
  })

  it('takes a date out of the front of a snippet instead of running it into the words', () => {
    const html = `<article data-testid="result"><a data-testid="result-title-a" href="https://news.test/a">T</a><div data-result="snippet"><span>Oct 20, 2026</span><span>Which coding agent is best?</span></div></article>
<article data-testid="result"><a data-testid="result-title-a" href="https://news.test/b">U</a><div data-result="snippet">3 days ago - Plain text, no dates after.</div></article>
<article data-testid="result"><a data-testid="result-title-a" href="https://news.test/c">V</a><div data-result="snippet"><span>Agents</span><span>in 2026</span></div></article>`
    const rows = duckDuckGoWebAdapter.parse(html, 10)
    expect(rows[0]).toMatchObject({
      snippet: 'Which coding agent is best?',
      publishedAt: 'Oct 20, 2026',
    })
    expect(rows[1]).toMatchObject({
      snippet: 'Plain text, no dates after.',
      publishedAt: '3 days ago',
    })
    expect(rows[2]).toEqual({
      title: 'V',
      url: 'https://news.test/c',
      snippet: 'Agents in 2026',
      engine: 'duckduckgo-web',
    })
  })

  it('leaves ordinary and unparsable links alone', () => {
    expect(unwrapRedirect('https://a.test/x')).toBe('https://a.test/x')
    expect(unwrapRedirect('http://[bad')).toBe('http://[bad')
  })
})

describe('the browser search provider', () => {
  const setup = (html: string, available = true) => {
    const clock = fakeClock(1_000_000)
    const urls: string[] = []
    const render: RenderFn = (url) => {
      urls.push(url)
      return Promise.resolve(html)
    }
    const provider = createBrowserSearchProvider({
      adapter: duckDuckGoWebAdapter,
      render,
      available: () => available,
      clock,
    })
    return { provider, clock, urls }
  }

  it('renders the results page and returns what the adapter reads', async () => {
    const { provider, urls } = setup(DDG_RESULTS_HTML)
    const rows = await provider.search('caching', { limit: 2 })
    expect(provider.id).toBe('browser')
    expect(rows.map((r) => r.url)).toEqual(['https://docs.test/caching', 'https://blog.test/vary'])
    expect(urls[0]).toContain('q=caching')
  })

  it('refuses when the browser is not installed, without rendering', async () => {
    const { provider, urls } = setup(DDG_RESULTS_HTML, false)
    await expect(provider.search('q', { limit: 1 })).rejects.toMatchObject({ code: 'unsupported' })
    expect(urls).toHaveLength(0)
  })

  it('allows one query per interval, then again after it', async () => {
    const { provider, clock, urls } = setup(DDG_RESULTS_HTML)
    await provider.search('a', { limit: 1 })
    await expect(provider.search('b', { limit: 1 })).rejects.toThrow(/every 10 seconds/)
    await clock.sleep(MIN_INTERVAL_MS)
    await provider.search('c', { limit: 1 })
    expect(urls).toHaveLength(2)
  })

  it('stops at the daily cap and starts a new day later', async () => {
    const clock = fakeClock(0)
    const provider = createBrowserSearchProvider({
      adapter: duckDuckGoWebAdapter,
      render: () => Promise.resolve(DDG_RESULTS_HTML),
      available: () => true,
      clock,
      dailyCap: 2,
      minIntervalMs: 0,
    })
    await provider.search('a', { limit: 1 })
    await provider.search('b', { limit: 1 })
    await expect(provider.search('c', { limit: 1 })).rejects.toThrow(/daily limit/)
    await clock.sleep(86_400_000)
    await provider.search('d', { limit: 1 })
    expect(DAILY_CAP).toBeGreaterThan(0)
  })

  it('stops for a long while after a bot check and never retries it', async () => {
    const { provider, clock, urls } = setup(CHALLENGE_HTML)
    await expect(provider.search('a', { limit: 1 })).rejects.toThrow(/bot check/)
    await clock.sleep(MIN_INTERVAL_MS * 2)
    await expect(provider.search('b', { limit: 1 })).rejects.toThrow(/not trying again/)
    expect(urls).toHaveLength(1)
    await clock.sleep(CHALLENGE_BACKOFF_MS)
    await expect(provider.search('c', { limit: 1 })).rejects.toThrow(/bot check/)
    expect(urls).toHaveLength(2)
  })

  it('returns nothing for a page with no results and no challenge', async () => {
    const { provider } = setup('<html><body>nothing</body></html>')
    expect(await provider.search('q', { limit: 3 })).toEqual([])
  })

  it('does not count a results page that merely mentions a captcha', async () => {
    const { provider } = setup(`${DDG_RESULTS_HTML}<script>var captcha = 1</script>`)
    expect((await provider.search('q', { limit: 3 })).length).toBeGreaterThan(0)
  })
})
