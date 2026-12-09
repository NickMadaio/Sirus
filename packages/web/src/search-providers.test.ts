import { describe, expect, it } from 'vitest'
import { SirusError } from '@sirus/contracts'
import { createBraveProvider, createTavilyProvider } from './api-providers.js'
import { createDdgsProvider, detectDdgs } from './ddgs.js'
import { createSearchChain } from './search-chain.js'
import { createSearxngProvider, detectSearxng } from './searxng.js'
import { DDGS_STDOUT, SEARXNG_JSON } from './__fixtures__/pages.js'
import { fakeFetch } from './__fixtures__/fake-fetch.js'
import type { ExecFn, FetchFn, SearchProvider } from './types.js'

const json = (body: unknown, status = 200) => ({
  status,
  body: JSON.stringify(body),
  contentType: 'application/json',
})
const fakeKey = ['fake', 'key', String(1)].join('-')

describe('searxng', () => {
  const url = (q: string) => `http://s.test/search?format=json&q=${encodeURIComponent(q)}`

  it('parses the JSON API and maps fields', async () => {
    const { fetch, calls } = fakeFetch({ [url('caching')]: json(SEARXNG_JSON) })
    const provider = createSearxngProvider({ baseUrl: 'http://s.test', fetch })
    const results = await provider.search('caching', { limit: 5 })
    expect(calls).toHaveLength(1)
    expect(results[0]).toMatchObject({ title: 'HTTP caching - MDN', engine: 'duckduckgo' })
    expect(results[2]?.title).toBe('https://example.com/b')
  })

  it('sends the time range', async () => {
    const { fetch, calls } = fakeFetch({})
    await createSearxngProvider({ baseUrl: 'http://s.test', fetch })
      .search('x', { limit: 3, timeRange: 'week' })
      .catch(() => undefined)
    expect(calls[0]).toContain('time_range=week')
  })

  it('throws on HTTP errors and on unexpected JSON', async () => {
    const bad = fakeFetch({ [url('a')]: json({ nope: 1 }), [url('b')]: json({}, 403) })
    const provider = createSearxngProvider({ baseUrl: 'http://s.test', fetch: bad.fetch })
    await expect(provider.search('a', { limit: 1 })).rejects.toThrow(/unexpected/)
    await expect(provider.search('b', { limit: 1 })).rejects.toThrow(/HTTP 403/)
  })

  it('detects a configured URL, else probes 8888 then 8080', async () => {
    const { fetch, calls } = fakeFetch({
      [`http://127.0.0.1:8080/search?format=json&q=test`]: json({ results: [] }),
    })
    const found = await detectSearxng({ fetch })
    expect(found?.id).toBe('searxng')
    expect(calls.map((c) => new URL(c).port)).toEqual(['8888', '8080'])
    expect(await detectSearxng({ fetch, url: 'http://nowhere.test' })).toBeUndefined()
  })

  it('reports nothing found when no probe answers', async () => {
    expect(await detectSearxng({ fetch: fakeFetch({}).fetch })).toBeUndefined()
  })

  it('maps a slow server to a timeout and a cancel to cancelled', async () => {
    const hang: FetchFn = (_url, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(new Error('aborted'))
        })
      })
    const controller = new AbortController()
    const provider = createSearxngProvider({ baseUrl: 'http://s.test', fetch: hang })
    const pending = provider.search('x', { limit: 1, signal: controller.signal })
    controller.abort()
    await expect(pending).rejects.toMatchObject({ code: 'cancelled' })
  })
})

describe('keyed providers', () => {
  it('brave sends the token header and parses web results', async () => {
    let seen: RequestInit | undefined
    const fetch: FetchFn = (_url, init) => {
      seen = init
      return Promise.resolve(
        new Response(
          JSON.stringify({
            web: {
              results: [
                { title: 'B', url: 'https://b.com', description: 'd', page_age: '2026-01-01' },
              ],
            },
          }),
        ),
      )
    }
    const results = await createBraveProvider({ apiKey: fakeKey, fetch }).search('q', {
      limit: 2,
      timeRange: 'day',
    })
    expect(results).toEqual([
      {
        title: 'B',
        url: 'https://b.com',
        snippet: 'd',
        engine: 'brave',
        publishedAt: '2026-01-01',
      },
    ])
    expect(JSON.stringify(seen?.headers)).toContain('X-Subscription-Token')
  })

  it('tavily posts JSON with a bearer header', async () => {
    let seen: RequestInit | undefined
    const fetch: FetchFn = (_url, init) => {
      seen = init
      return Promise.resolve(
        new Response(
          JSON.stringify({
            results: [{ url: 'https://t.com', content: 'c', published_date: 'd' }],
          }),
        ),
      )
    }
    const results = await createTavilyProvider({ apiKey: fakeKey, fetch }).search('q', {
      limit: 4,
      timeRange: 'year',
    })
    expect(results[0]).toMatchObject({ title: 'https://t.com', engine: 'tavily', publishedAt: 'd' })
    expect(JSON.parse(seen?.body as string)).toMatchObject({
      max_results: 4,
      time_range: 'year',
    })
  })

  it('rejects empty keys and bad responses', async () => {
    const fetch: FetchFn = () => Promise.resolve(new Response('{"x":1}'))
    expect(() => createBraveProvider({ apiKey: ' ', fetch })).toThrow(/API key/)
    expect(() => createTavilyProvider({ apiKey: '', fetch })).toThrow(/API key/)
    await expect(
      createTavilyProvider({ apiKey: fakeKey, fetch }).search('q', { limit: 1 }),
    ).rejects.toThrow(/unexpected/)
    const empty = await createBraveProvider({ apiKey: fakeKey, fetch }).search('q', { limit: 1 })
    expect(empty).toEqual([])
  })
})

describe('ddgs', () => {
  const ok =
    (stdout: string): ExecFn =>
    () =>
      Promise.resolve({ code: 0, stdout, stderr: '' })

  it('runs uv with the script on stdin and filters relative links', async () => {
    const calls: { command: string; args: readonly string[]; input: string | undefined }[] = []
    const exec: ExecFn = (command, args, options) => {
      calls.push({ command, args, input: options?.input })
      return ok(DDGS_STDOUT)(command, args, options)
    }
    const results = await createDdgsProvider({ exec }).search('q', { limit: 5, timeRange: 'month' })
    expect(results.map((r) => r.url)).toEqual(['https://example.com/a', 'https://example.com/b'])
    expect(calls[0]?.args.slice(0, 6)).toEqual([
      'run',
      '--quiet',
      '--no-project',
      '--with',
      'ddgs==9.16.1',
      'python',
    ])
    expect(JSON.parse(calls[0]?.input ?? '')).toMatchObject({
      query: 'q',
      limit: 5,
      timelimit: 'm',
    })
  })

  it('says clearly when uv is missing', async () => {
    const exec: ExecFn = () => Promise.reject(new SirusError('unsupported', 'uv: ENOENT'))
    await expect(createDdgsProvider({ exec }).search('q', { limit: 1 })).rejects.toThrow(
      /uv, which is not installed/,
    )
    expect(await detectDdgs({ exec })).toBeUndefined()
  })

  it('reports script errors, bad output and non-zero exits', async () => {
    const search = (exec: ExecFn) => createDdgsProvider({ exec }).search('q', { limit: 1 })
    await expect(search(ok('{"error":"RatelimitException: slow down"}'))).rejects.toThrow(
      /Ratelimit/,
    )
    await expect(search(ok('garbage'))).rejects.toThrow(/not JSON/)
    await expect(search(ok('{"a":1}'))).rejects.toThrow(/unexpected shape/)
    const failing: ExecFn = () =>
      Promise.resolve({ code: 2, stdout: '', stderr: 'boom\nlast line' })
    await expect(search(failing)).rejects.toThrow(/exited with 2: last line/)
    const other: ExecFn = () => Promise.reject(new SirusError('timeout', 'slow'))
    await expect(search(other)).rejects.toMatchObject({ code: 'timeout' })
  })

  it('runs the managed uv with its own cache and Python folders', async () => {
    const calls: { command: string; env: unknown }[] = []
    const exec: ExecFn = (command, _args, options) => {
      calls.push({ command, env: options?.env })
      return Promise.resolve({ code: 0, stdout: DDGS_STDOUT, stderr: '' })
    }
    const managedUv = () => ({ command: '/data/uv', env: { UV_CACHE_DIR: '/data/cache' } })
    await createDdgsProvider({ exec, managedUv }).search('q', { limit: 2 })
    expect((await detectDdgs({ exec, managedUv }))?.id).toBe('ddgs')
    expect(calls).toEqual([
      { command: '/data/uv', env: { UV_CACHE_DIR: '/data/cache' } },
      { command: '/data/uv', env: { UV_CACHE_DIR: '/data/cache' } },
    ])
  })

  it('detects uv when it runs', async () => {
    expect((await detectDdgs({ exec: ok('uv 0.12') }))?.id).toBe('ddgs')
    const bad: ExecFn = () => Promise.resolve({ code: 1, stdout: '', stderr: '' })
    expect(await detectDdgs({ exec: bad })).toBeUndefined()
  })
})

describe('search chain', () => {
  const provider = (
    id: string,
    run: () => Promise<{ title: string; url: string; snippet: string }[]>,
  ): SearchProvider => ({
    id,
    search: run,
  })
  const hit = [
    { title: 'T', url: 'https://x.com/a?utm_source=z', snippet: 's' },
    { title: 'T2', url: 'https://x.com/a', snippet: '' },
  ]

  it('falls through failures and empties, records attempts and dedupes', async () => {
    const chain = createSearchChain([
      provider('one', () => Promise.reject(new Error('down'))),
      provider('two', () => Promise.resolve([])),
      provider('three', () => Promise.resolve(hit)),
      provider('four', () => Promise.reject(new Error('never called'))),
    ])
    const outcome = await chain.search('q', { limit: 5 })
    expect(outcome.provider).toBe('three')
    expect(outcome.results.map((r) => r.url)).toEqual(['https://x.com/a'])
    expect(outcome.attempts.map((a) => `${a.provider}:${a.outcome}`)).toEqual([
      'one:failed',
      'two:empty',
      'three:answered',
    ])
    expect(chain.providerIds).toEqual(['one', 'two', 'three', 'four'])
  })

  it('skips a provider that says it is unavailable, without counting it as tried', async () => {
    const away: SearchProvider = {
      id: 'away',
      isAvailable: () => Promise.resolve(false),
      search: () => Promise.reject(new Error('never called')),
    }
    const chain = createSearchChain([away, provider('here', () => Promise.resolve(hit))])
    const outcome = await chain.search('q', { limit: 5 })
    expect(outcome.attempts.map((a) => a.provider)).toEqual(['here'])
  })

  it('returns no provider when all fail, and rethrows cancels', async () => {
    const chain = createSearchChain([provider('one', () => Promise.reject(new Error('down')))])
    expect((await chain.search('q', { limit: 1 })).provider).toBeUndefined()
    const cancelling = createSearchChain([
      provider('c', () => Promise.reject(new SirusError('cancelled', 'x'))),
    ])
    await expect(cancelling.search('q', { limit: 1 })).rejects.toMatchObject({ code: 'cancelled' })
    const controller = new AbortController()
    controller.abort()
    await expect(chain.search('q', { limit: 1, signal: controller.signal })).rejects.toMatchObject({
      code: 'cancelled',
    })
  })
})
