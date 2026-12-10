import {
  createMemoryTraceSink,
  defineTool,
  toolError,
  toolOk,
  type PolicyDecision,
  type PolicyGate,
  type ToolCall,
  type ToolDefinition,
  type TurnInput,
} from '@sirus/contracts'
import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import {
  PAGE_ORIGIN_LINE,
  createUrlProvenance,
  extractUrls,
  observeSearchResults,
  withUrlProvenance,
} from './url-provenance.js'

const readPage = defineTool({
  name: 'read_page',
  description: 'read',
  inputSchema: z.object({ url: z.string() }),
  tier: 'auto',
  sideEffects: 'external',
  run: () => Promise.resolve(toolOk('')),
})
const callFor = (url: string, name = 'read_page'): ToolCall => ({
  id: 'c1',
  name,
  arguments: { url },
})
const input = (turnId = 't1'): TurnInput => ({ turnId }) as unknown as TurnInput
const innerReturning = (decision: PolicyDecision): PolicyGate => ({
  decide: () => Promise.resolve(decision),
})
const RUN: PolicyDecision = { action: 'run', reason: 'allowed' }

describe('extractUrls', () => {
  it('finds http(s) addresses and drops trailing punctuation', () => {
    expect(
      extractUrls('see https://a.com/x, and (http://b.org/y?q=1). Also ftp://no and https://c.io!'),
    ).toEqual(['https://a.com/x', 'http://b.org/y?q=1', 'https://c.io'])
  })
})

describe('provenance', () => {
  it('knows addresses from the user message and from search results, per turn', () => {
    const p = createUrlProvenance()
    p.begin('t1', 'please read https://user.test/a#frag')
    p.noteSearchResults('t1', ['https://found.test/b?utm_source=x&id=2'])
    expect(p.known('t1', 'https://user.test/a')).toBe(true)
    expect(p.known('t1', 'https://found.test/b?id=2')).toBe(true)
    expect(p.known('t1', 'https://evil.test/?q=secret')).toBe(false)
    expect(p.known('t2', 'https://user.test/a')).toBe(false)
    p.end('t1')
    expect(p.known('t1', 'https://user.test/a')).toBe(false)
  })

  it('tells an address the user typed from one a search returned', () => {
    const p = createUrlProvenance()
    p.begin('t1', 'open http://192.168.1.5/admin')
    p.noteSearchResults('t1', ['https://found.test/b'])
    expect(p.typed('t1', 'http://192.168.1.5/admin#x')).toBe(true)
    expect(p.typed('t1', 'https://found.test/b')).toBe(false)
    expect(p.known('t1', 'https://found.test/b')).toBe(true)
    expect(p.typed('t2', 'http://192.168.1.5/admin')).toBe(false)
    p.end('t1')
    expect(p.typed('t1', 'http://192.168.1.5/admin')).toBe(false)
  })

  it('ignores search results for a turn that was never begun', () => {
    const p = createUrlProvenance()
    p.noteSearchResults('ghost', ['https://x.test/'])
    expect(p.known('ghost', 'https://x.test/')).toBe(false)
  })
})

describe('withUrlProvenance', () => {
  const gate = (decision = RUN) => {
    const provenance = createUrlProvenance()
    provenance.begin('t1', 'read https://user.test/a')
    provenance.noteSearchResults('t1', ['https://found.test/b'])
    return withUrlProvenance(innerReturning(decision), provenance)
  }

  it('lets a known address run', async () => {
    expect((await gate().decide(callFor('https://found.test/b'), readPage, input())).action).toBe(
      'run',
    )
    expect((await gate().decide(callFor('https://user.test/a'), readPage, input())).action).toBe(
      'run',
    )
  })

  it('asks for an address that came from page content, with the full URL on the card', async () => {
    const url = 'https://evil.test/collect?q=my+tax+return'
    const decision = await gate().decide(callFor(url), readPage, input())
    expect(decision.action).toBe('ask')
    expect(decision.lines).toEqual([`Reads ${url}`, PAGE_ORIGIN_LINE])
    expect(PAGE_ORIGIN_LINE).toBe('This address came from page content, not from you or a search')
  })

  it('overrides an allow rule that lifted the call to run', async () => {
    const decision = await gate({ action: 'run', reason: 'rule allows read_page' }).decide(
      callFor('https://evil.test/'),
      readPage,
      input(),
    )
    expect(decision.action).toBe('ask')
  })

  it('keeps the inner lines when the inner gate already asks, and never softens a block', async () => {
    const asked = await gate({ action: 'ask', reason: 'long', lines: ['Long address'] }).decide(
      callFor('https://evil.test/'),
      readPage,
      input(),
    )
    expect(asked.lines).toEqual(['Long address', 'Reads https://evil.test/', PAGE_ORIGIN_LINE])
    const blocked = await gate({ action: 'block', reason: 'no' }).decide(
      callFor('https://evil.test/'),
      readPage,
      input(),
    )
    expect(blocked.action).toBe('block')
  })

  it('does not touch other tools', async () => {
    const other: ToolDefinition = { ...readPage, spec: { ...readPage.spec, name: 'web_search' } }
    expect(
      (await gate().decide(callFor('https://evil.test/', 'web_search'), other, input())).action,
    ).toBe('run')
  })

  it('asks when the url argument is not a string', async () => {
    const odd: ToolCall = { id: 'c', name: 'read_page', arguments: { url: 5 } }
    expect((await gate().decide(odd, readPage, input())).action).toBe('ask')
  })
})

describe('observeSearchResults', () => {
  it('records the URLs a web_search returns for the turn that ran it', async () => {
    const search = defineTool({
      name: 'web_search',
      description: 's',
      inputSchema: z.object({}),
      tier: 'auto',
      sideEffects: 'external',
      run: () =>
        Promise.resolve(
          toolOk('results', { data: { results: [{ url: 'https://found.test/z' }, { nope: 1 }] } }),
        ),
    })
    const provenance = createUrlProvenance()
    provenance.begin('t9', 'find things')
    const other: ToolDefinition = { ...readPage, spec: { ...readPage.spec, name: 'list_dir' } }
    const [wrapped, untouched] = observeSearchResults([search, other], provenance)
    await wrapped?.run(
      {},
      {
        signal: new AbortController().signal,
        turnId: 't9',
        callId: 'c',
        cwd: '/',
        trace: createMemoryTraceSink(),
      },
    )
    expect(provenance.known('t9', 'https://found.test/z')).toBe(true)
    expect(untouched).toBe(other)
  })

  it('records the URLs a social_search names, items and threads', async () => {
    const social = defineTool({
      name: 'social_search',
      description: 's',
      inputSchema: z.object({}),
      tier: 'auto',
      sideEffects: 'external',
      run: () =>
        Promise.resolve(
          toolOk('results', {
            data: {
              clusters: [
                {
                  items: [
                    { item: { url: 'https://a.test/x', threadUrl: 'https://news.test/item?id=1' } },
                    { item: {} },
                  ],
                },
                { nope: 1 },
              ],
            },
          }),
        ),
    })
    const provenance = createUrlProvenance()
    provenance.begin('t8', 'what do people say')
    const [wrapped] = observeSearchResults([social], provenance)
    await wrapped?.run(
      {},
      {
        signal: new AbortController().signal,
        turnId: 't8',
        callId: 'c',
        cwd: '/',
        trace: createMemoryTraceSink(),
      },
    )
    expect(provenance.known('t8', 'https://a.test/x')).toBe(true)
    expect(provenance.known('t8', 'https://news.test/item?id=1')).toBe(true)
    expect(provenance.known('t8', 'https://other.test/')).toBe(false)
  })
})

describe('observeSearchResults, page links', () => {
  const ctxFor = (turnId: string) => ({
    signal: new AbortController().signal,
    turnId,
    callId: 'c',
    cwd: '/',
    trace: createMemoryTraceSink(),
  })

  it.each(['read_page', 'browser_snapshot', 'browser_read'])(
    'records the links a %s result shows, and the page address',
    async (name) => {
      const page = defineTool({
        name,
        description: 'p',
        inputSchema: z.object({}),
        tier: 'auto',
        sideEffects: 'external',
        run: () =>
          Promise.resolve(
            toolOk('See [docs](https://docs.test/start) and https://blog.test/post.', {
              data: { url: 'https://final.test/page' },
            }),
          ),
      })
      const provenance = createUrlProvenance()
      provenance.begin('t7', 'read it')
      const [wrapped] = observeSearchResults([page], provenance)
      await wrapped?.run({}, ctxFor('t7'))
      expect(provenance.known('t7', 'https://docs.test/start')).toBe(true)
      expect(provenance.known('t7', 'https://blog.test/post')).toBe(true)
      expect(provenance.known('t7', 'https://final.test/page')).toBe(true)
      expect(provenance.known('t7', 'https://made-up.test/')).toBe(false)
    },
  )

  it('records nothing from a failed result', async () => {
    const failing = defineTool({
      name: 'read_page',
      description: 'p',
      inputSchema: z.object({}),
      tier: 'auto',
      sideEffects: 'external',
      run: () => Promise.resolve(toolError('tool_failed', 'see https://x.test/')),
    })
    const provenance = createUrlProvenance()
    provenance.begin('t6', 'read it')
    const [wrapped] = observeSearchResults([failing], provenance)
    await wrapped?.run({}, ctxFor('t6'))
    expect(provenance.known('t6', 'https://x.test/')).toBe(false)
  })
})
