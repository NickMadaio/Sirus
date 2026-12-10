import { describe, expect, it } from 'vitest'
import {
  createFixedClock,
  createMemoryTraceSink,
  SirusError,
  type ToolContext,
  type TurnEvent,
} from '@sirus/contracts'
import { createPageReader } from './page-reader.js'
import { researchSystemPrompt } from './research.js'
import { collectSources } from './sources.js'
import { createSearchChain } from './search-chain.js'
import { createWebTools } from './tools.js'
import { nodeExec } from './exec.js'
import { ARTICLE_HTML, CLOUDFLARE_HTML, JS_SHELL_HTML, ROBOTS_TXT } from './__fixtures__/pages.js'
import { fakeClock, fakeFetch, type FakeRoute } from './__fixtures__/fake-fetch.js'
import type { SearchProvider } from './types.js'
import type { LookupAll } from './url.js'

const PAGE = 'https://docs.test/docs/caching'
const ctx = (): ToolContext => ({
  signal: new AbortController().signal,
  turnId: 't1',
  callId: 'c1',
  cwd: '/',
  trace: createMemoryTraceSink(),
})

function setup(
  routes: Record<string, FakeRoute | Error> = {},
  providers: SearchProvider[] = [],
  extra = {},
) {
  const fake = fakeFetch({ [PAGE]: { body: ARTICLE_HTML }, ...routes })
  const reader = createPageReader({ fetch: fake.fetch, clock: fakeClock(), ...extra })
  const [search, read] = createWebTools({ search: createSearchChain(providers), reader })
  if (search === undefined || read === undefined) throw new Error('tools missing')
  return { search, read, reader, fake }
}

const answering: SearchProvider = {
  id: 'fake',
  search: () =>
    Promise.resolve([
      { title: 'Caching', url: 'https://docs.test/docs/caching#x', snippet: 'About   caching' },
      { title: 'Other', url: 'https://docs.test/other', snippet: '' },
    ]),
}

describe('tool definitions', () => {
  it('are auto-tier, external, with generated schemas', () => {
    const { search, read } = setup()
    for (const tool of [search, read]) {
      expect(tool.tier).toBe('auto')
      expect(tool.sideEffects).toBe('external')
    }
    expect(search.spec.name).toBe('web_search')
    expect(read.spec.name).toBe('read_page')
    expect(search.inputSchema.safeParse({ query: 'x', limit: 11 }).success).toBe(false)
    expect(search.inputSchema.parse({ query: 'x' })).toMatchObject({ limit: 5 })
    expect(read.inputSchema.safeParse({ url: 'ftp://x.com' }).success).toBe(false)
  })
})

describe('web_search', () => {
  it('keeps numbering across one turn and restarts for the next', async () => {
    const { search } = setup({}, [answering])
    const turn = (turnId: string): ToolContext => ({ ...ctx(), turnId })
    const first = await search.run({ query: 'caching', limit: 5 }, turn('a'))
    const second = await search.run({ query: 'caching again', limit: 5 }, turn('a'))
    const other = await search.run({ query: 'caching', limit: 5 }, turn('b'))
    expect(first.content).toContain('[1] Caching')
    expect(second.content).toContain('[3] Caching')
    expect(second.content).toContain('[4] Other')
    expect(second.content).not.toContain('[1] ')
    expect(other.content).toContain('[1] Caching')
  })

  it('returns numbered, untrusted results with the provider', async () => {
    const { search } = setup({}, [answering])
    const result = await search.run({ query: 'caching', limit: 5, timeRange: 'week' }, ctx())
    expect(result).toMatchObject({ ok: true, untrusted: true })
    expect(result.content).toContain(
      '[1] Caching\n    https://docs.test/docs/caching\n    About caching',
    )
    expect(result.content).toContain('[2] Other')
    expect(result.content).toContain('via fake')
    expect(result.data).toMatchObject({
      provider: 'fake',
      results: [{ title: 'Caching', source: 'fake' }, { source: 'fake' }],
      links: [{ url: 'https://docs.test/docs/caching', title: 'Caching' }, { title: 'Other' }],
    })
  })

  it('marks reference-only answers and says so', async () => {
    const wiki: SearchProvider = {
      id: 'wikipedia',
      search: () =>
        Promise.resolve([
          {
            title: 'Ollama',
            url: 'https://en.wikipedia.org/wiki/Ollama',
            snippet: 's',
            referenceOnly: true,
          },
        ]),
    }
    const result = await setup({}, [wiki]).search.run({ query: 'q', limit: 5 }, ctx())
    expect(result.content).toContain('[1] Ollama (reference)')
    expect(result.content).toContain('Only reference sources answered')
    expect(result.data).toMatchObject({ results: [{ source: 'wikipedia', referenceOnly: true }] })
  })

  it('errors when nothing is configured, results are empty, or providers fail', async () => {
    const none = await setup().search.run({ query: 'q', limit: 5 }, ctx())
    expect(none).toMatchObject({ ok: false, error: { code: 'unsupported' } })
    const empty: SearchProvider = { id: 'e', search: () => Promise.resolve([]) }
    const noHits = await setup({}, [empty]).search.run({ query: 'q', limit: 5 }, ctx())
    expect(noHits).toMatchObject({ ok: false, untrusted: true })
    expect(noHits.content).toContain('No results')
    const away: SearchProvider = {
      id: 'away',
      isAvailable: () => Promise.resolve(false),
      search: () => Promise.resolve([]),
    }
    const skipped = await setup({}, [away]).search.run({ query: 'q', limit: 5 }, ctx())
    expect(skipped).toMatchObject({ ok: false, untrusted: true })
    expect(skipped.content).toContain('No search source is switched on')
    expect(skipped.content).toContain('Tavily, Exa or Brave')
    expect(skipped.content).toContain('local search tools')
    expect(skipped.content).toContain("SIRUS's own browser")
    const stillEmpty = await setup({}, [away, empty]).search.run({ query: 'q', limit: 5 }, ctx())
    expect(stillEmpty.content).toContain('No results')
    expect(stillEmpty.content).toContain('Tavily, Exa or Brave')
    const down: SearchProvider = {
      id: 'd',
      search: () => Promise.reject(new SirusError('timeout', 'slow')),
    }
    const failed = await setup({}, [down]).search.run({ query: 'q', limit: 5 }, ctx())
    expect(failed.content).toContain('d: slow')
    expect(failed.content).toContain('Tavily, Exa or Brave')
    expect(failed.content).toContain('local search tools')
  })
})

describe('read_page', () => {
  it('returns a header and the best chunks for the query', async () => {
    const { read } = setup()
    const result = await read.run({ url: PAGE, query: 'Vary header', maxChars: 2000 }, ctx())
    expect(result).toMatchObject({ ok: true, untrusted: true })
    expect(result.content).toMatch(/^# Caching Headers Explained/)
    expect(result.content).toContain('URL: https://docs.test/docs/caching')
    expect(result.content).toContain('By: Ada Example | Published: 2026-03-04')
    expect(result.content).toContain('Vary')
  })

  it('notes omitted sections when the budget is small', async () => {
    const { read } = setup()
    const cut = await read.run({ url: PAGE, maxChars: 500 }, ctx())
    expect(cut.content).toContain('[cut:')
    const section = (n: number) =>
      `<h2>Part ${n}</h2><p>${`word${n} filler text. `.repeat(400)}</p>`
    const big = `<html><body><article><h1>Big</h1>${[1, 2, 3, 4].map(section).join('')}</article></body></html>`
    const { read: bigRead } = setup({ 'https://docs.test/big': { body: big } })
    const result = await bigRead.run(
      { url: 'https://docs.test/big', query: 'word3', maxChars: 5500 },
      ctx(),
    )
    expect(result.content).toContain('more section(s) not shown')
    expect(result.content).toContain('word3')
  })

  it('reports the verdict when the page is not ok', async () => {
    const { read } = setup({
      'https://docs.test/shell': { body: JS_SHELL_HTML },
      'https://docs.test/cf': { body: CLOUDFLARE_HTML },
    })
    const shell = await read.run({ url: 'https://docs.test/shell', maxChars: 2000 }, ctx())
    expect(shell).toMatchObject({ ok: false, untrusted: true })
    expect(shell.content).toContain('js_shell')
    const cf = await read.run({ url: 'https://docs.test/cf', maxChars: 2000 }, ctx())
    expect(cf.content).toContain('challenge')
  })
})

describe('page reader politeness', () => {
  it('refuses private hosts, non-http URLs and robots-disallowed paths', async () => {
    const { reader, fake } = setup({
      'https://docs.test/robots.txt': { body: ROBOTS_TXT, contentType: 'text/plain' },
      'https://docs.test/private/page': { body: ARTICLE_HTML },
    })
    expect((await reader.read('http://127.0.0.1:8080/admin')).note).toMatch(/private-network/)
    expect((await reader.read('file:///etc/passwd')).verdict).toBe('not_html')
    const blocked = await reader.read('https://docs.test/private/page')
    expect(blocked).toMatchObject({ verdict: 'blocked' })
    expect(blocked.note).toMatch(/robots/)
    expect(fake.calls).toEqual(['https://docs.test/robots.txt'])
    const allowed = await createPageReader({
      fetch: fake.fetch,
      clock: fakeClock(),
      allowPrivateHosts: true,
    }).read('http://127.0.0.1:1/')
    expect(allowed.status).toBe(404)
  })

  it('re-checks every redirect hop against the private-host block', async () => {
    const calls: string[] = []
    const redirecting = (location: string) => (input: string) => {
      calls.push(input)
      if (input.endsWith('/robots.txt')) return Promise.resolve(new Response('', { status: 404 }))
      if (input === 'https://public.test/start') {
        return Promise.resolve(new Response('', { status: 302, headers: { location } }))
      }
      return Promise.resolve(
        new Response(ARTICLE_HTML, { headers: { 'content-type': 'text/html' } }),
      )
    }
    const sneaky = createPageReader({
      fetch: redirecting('http://169.254.169.254/latest/meta-data'),
      clock: fakeClock(),
    })
    const blocked = await sneaky.read('https://public.test/start')
    expect(blocked.verdict).toBe('blocked')
    expect(blocked.note).toMatch(/private-network/)
    expect(calls).not.toContain('http://169.254.169.254/latest/meta-data')
    const friendly = createPageReader({
      fetch: redirecting('/docs/caching'),
      clock: fakeClock(),
    })
    const ok = await friendly.read('https://public.test/start')
    expect(ok.verdict).toBe('ok')
    expect(ok.finalUrl).toBe('https://public.test/docs/caching')
  })

  it('resolves names and refuses ones that point at a private address, at every hop', async () => {
    const calls: string[] = []
    const lookup: LookupAll = (host) =>
      Promise.resolve([
        { address: host === 'rebind.test' ? '10.0.0.7' : '93.184.216.34', family: 4 },
      ])
    const fetch = (input: string) => {
      calls.push(input)
      if (input.endsWith('/robots.txt')) return Promise.resolve(new Response('', { status: 404 }))
      if (input === 'https://public.test/start') {
        return Promise.resolve(
          new Response('', { status: 302, headers: { location: 'https://rebind.test/in' } }),
        )
      }
      return Promise.resolve(
        new Response(ARTICLE_HTML, { headers: { 'content-type': 'text/html' } }),
      )
    }
    const reader = createPageReader({ fetch, clock: fakeClock(), lookup })
    const direct = await reader.read('https://rebind.test/x')
    expect(direct.verdict).toBe('blocked')
    expect(direct.note).toMatch(/private/)
    const hop = await reader.read('https://public.test/start')
    expect(hop.verdict).toBe('blocked')
    expect(calls).not.toContain('https://rebind.test/in')
    expect((await reader.read('http://[::ffff:7f00:1]/')).verdict).toBe('blocked')
    expect((await reader.read('http://localhost./')).verdict).toBe('blocked')
    expect((await reader.read('http://[::7f00:1]/')).verdict).toBe('blocked')
    expect((await reader.read('http://100.64.0.1/')).verdict).toBe('blocked')
  })

  it('can skip robots.txt, spaces requests per host and remembers bad pages', async () => {
    const clock = fakeClock()
    const fake = fakeFetch({
      [PAGE]: { body: ARTICLE_HTML },
      'https://docs.test/shell': { body: JS_SHELL_HTML },
    })
    const reader = createPageReader({ fetch: fake.fetch, clock, respectRobots: false })
    await reader.read(PAGE)
    await reader.read('https://docs.test/shell')
    expect(clock.sleeps).toEqual([1000])
    const again = await reader.read('https://docs.test/shell')
    expect(again.note).toMatch(/remembered/)
    expect(fake.calls).toEqual([PAGE, 'https://docs.test/shell'])
    expect(reader.titleOf(`${PAGE}#frag`)).toContain('Caching Headers')
  })

  it('renders a URL at most once, and reuses that render for later reads', async () => {
    let escalated = 0
    const escalate = () => {
      escalated += 1
      return Promise.resolve(JS_SHELL_HTML)
    }
    const url = 'https://docs.test/spa'
    const clock = fakeClock()
    const reader = createPageReader({
      fetch: fakeFetch({ [url]: { body: JS_SHELL_HTML } }).fetch,
      clock,
      respectRobots: false,
      negativeCacheTtlMs: 1,
      escalate,
    })
    for (let i = 0; i < 4; i += 1) {
      await reader.read(url)
      void clock.sleep(10)
    }
    expect(escalated).toBe(1)
  })
})

describe('rendered reads', () => {
  const url = 'https://docs.test/spa'
  const make = (escalate: () => Promise<string>) =>
    createPageReader({
      fetch: fakeFetch({ [url]: { body: JS_SHELL_HTML } }).fetch,
      clock: fakeClock(),
      respectRobots: false,
      negativeCacheTtlMs: 1,
      escalate,
    })

  it('keeps a good render so the same page is read again without rendering again', async () => {
    let escalated = 0
    const reader = make(() => {
      escalated += 1
      return Promise.resolve(ARTICLE_HTML)
    })
    const first = await reader.read(url)
    const second = await reader.read(url)
    expect(first).toMatchObject({ verdict: 'ok', layer: 'render' })
    expect(second).toMatchObject({ verdict: 'ok', layer: 'render' })
    expect(escalated).toBe(1)
  })

  it('does not try a second render after one failed, and falls back to the plain read', async () => {
    let escalated = 0
    const reader = make(() => {
      escalated += 1
      return Promise.reject(new Error('browser not ready'))
    })
    expect((await reader.read(url)).verdict).toBe('js_shell')
    await new Promise((resolve) => setTimeout(resolve, 5))
    expect((await reader.read(url)).verdict).toBe('js_shell')
    expect(escalated).toBe(1)
  })

  it('forgets the oldest kept renders beyond a limit', async () => {
    let escalated = 0
    const routes = Object.fromEntries(
      Array.from({ length: 34 }, (_, i) => [
        `https://docs.test/p${String(i)}`,
        { body: JS_SHELL_HTML },
      ]),
    )
    const reader = createPageReader({
      fetch: fakeFetch(routes).fetch,
      clock: fakeClock(),
      respectRobots: false,
      negativeCacheTtlMs: 1,
      escalate: () => {
        escalated += 1
        return Promise.resolve(ARTICLE_HTML)
      },
    })
    for (let i = 0; i < 34; i += 1) await reader.read(`https://docs.test/p${String(i)}`)
    expect(escalated).toBe(34)
  })
})

describe('research helpers', () => {
  const base = { turnId: 't', ts: '2026-01-01T00:00:00.000Z' }
  const call = (
    seq: number,
    callId: string,
    name: string,
    args: Record<string, string>,
  ): TurnEvent => ({ ...base, seq, type: 'tool.call', callId, name, label: 'x', args })
  const result = (seq: number, callId: string, status: 'ok' | 'error'): TurnEvent => ({
    ...base,
    seq,
    type: 'tool.result',
    callId,
    status,
    summary: 's',
    untrusted: true,
    durationMs: 1,
  })

  it('collects only URLs that read_page returned ok, deduped and numbered', () => {
    const events = [
      call(1, 'a', 'read_page', { url: 'https://a.com/x?utm_source=q' }),
      result(2, 'a', 'ok'),
      call(3, 'b', 'read_page', { url: 'https://b.com/paywalled' }),
      result(4, 'b', 'error'),
      call(5, 'c', 'web_search', { query: 'q' }),
      result(6, 'c', 'ok'),
      call(7, 'd', 'read_page', { url: 'https://a.com/x#again' }),
      result(8, 'd', 'ok'),
      call(9, 'e', 'read_page', { url: 'https://e.com/y' }),
      result(10, 'e', 'ok'),
      call(11, 'f', 'read_page', {}),
      result(12, 'f', 'ok'),
    ]
    const sources = collectSources(events, {
      titleFor: (u) => (u.includes('e.com') ? 'E page' : undefined),
    })
    expect(sources).toEqual([
      { n: 1, title: 'a.com', location: 'https://a.com/x?utm_source=q', kind: 'web', callId: 'a' },
      { n: 2, title: 'E page', location: 'https://e.com/y', kind: 'web', callId: 'e' },
    ])
  })

  it('has a prompt that asks for citations and read-only sources', () => {
    const prompt = researchSystemPrompt()
    expect(prompt).toContain('read_page')
    expect(prompt).toContain('[1]')
    expect(prompt).toContain('Sources')
    expect(createFixedClock(0).now()).toBe(0)
  })
})

describe('nodeExec', () => {
  it('runs a program with stdin, reports exits, missing programs, timeouts and cancels', async () => {
    const echo = await nodeExec(process.execPath, ['-e', 'process.stdin.pipe(process.stdout)'], {
      input: 'hi',
    })
    expect(echo).toMatchObject({ code: 0, stdout: 'hi' })
    const exit = await nodeExec(process.execPath, ['-e', 'process.exit(3)'])
    expect(exit.code).toBe(3)
    await expect(nodeExec('sirus-no-such-program', [])).rejects.toMatchObject({
      code: 'unsupported',
    })
    await expect(
      nodeExec(process.execPath, ['-e', 'setTimeout(()=>{},5000)'], { timeoutMs: 50 }),
    ).rejects.toMatchObject({ code: 'timeout' })
    const controller = new AbortController()
    const pending = nodeExec(process.execPath, ['-e', 'setTimeout(()=>{},5000)'], {
      signal: controller.signal,
    })
    setTimeout(() => {
      controller.abort()
    }, 30)
    await expect(pending).rejects.toMatchObject({ code: 'cancelled' })
    await expect(nodeExec('x', [], { signal: AbortSignal.abort() })).rejects.toMatchObject({
      code: 'cancelled',
    })
  })
})
