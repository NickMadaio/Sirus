import { describe, expect, it, vi } from 'vitest'
import {
  SirusError,
  createMemoryTraceSink,
  type PolicyGate,
  type ToolCall,
  type ToolContext,
  type ToolDefinition,
  type TurnInput,
} from '@sirus/contracts'
import type { ElementInfo, SendScope } from './element-info.js'
import type { BrowserPage, PageResult } from './page.js'
import { withBrowserPolicy, type BrowserPolicyView } from './policy.js'
import type { BlockedSend } from './request-guard.js'
import { elementInfo } from './test-elements.js'
import { BROWSER_TOOL_NAMES, createBrowserTools, type BrowserToolDeps } from './tools.js'

function must<T>(value: T | undefined): T {
  if (value === undefined) throw new Error('expected a value')
  return value
}

const ok = (message: string): PageResult => ({ ok: true, message })
const no = (message: string): PageResult => ({ ok: false, message })

function fakeSpies() {
  return {
    goto: vi.fn<BrowserPage['goto']>(() => Promise.resolve(ok('Opened https://shop.test/.'))),
    click: vi.fn<BrowserPage['click']>(() => Promise.resolve(ok('Clicked e1.'))),
    type: vi.fn<BrowserPage['type']>(() => Promise.resolve(ok('Typed into e2.'))),
    select: vi.fn<BrowserPage['select']>(() => Promise.resolve(ok('Chose "Blue" in e3.'))),
  }
}

function fakePage(
  over: Partial<BrowserPage> = {},
  spies: ReturnType<typeof fakeSpies> = fakeSpies(),
): BrowserPage {
  return {
    targetId: 't',
    url: () => 'https://shop.test/',
    goto: spies.goto,
    snapshot: () => Promise.resolve('Page: Shop\n[e1] link "Cart"'),
    describe: () => Promise.resolve(undefined),
    click: spies.click,
    type: spies.type,
    select: spies.select,
    back: () => Promise.resolve(ok('Went back.')),
    html: () =>
      Promise.resolve('<html><head><title>Shop</title></head><body><p>Hello</p></body></html>'),
    text: () => Promise.resolve(''),
    lastBlockedSend: () => undefined,
    close: () => Promise.resolve(),
    ...over,
  }
}

const ctx = (policy?: ToolContext['policy']): ToolContext => ({
  signal: new AbortController().signal,
  turnId: 'turn-1',
  callId: 'call-1',
  cwd: '/',
  trace: createMemoryTraceSink(),
  ...(policy === undefined ? {} : { policy }),
})

function setup(
  page?: BrowserPage,
  over: Partial<BrowserToolDeps> = {},
  spies: ReturnType<typeof fakeSpies> = fakeSpies(),
) {
  const used = page ?? fakePage({}, spies)
  const offers = new Map<string, SendScope>()
  const turns: string[] = []
  const deps: BrowserToolDeps = {
    browser: {
      interactivePage: (turnId) => {
        turns.push(turnId)
        return Promise.resolve(used)
      },
      takeOffer: (turnId, callId) => offers.get(`${turnId}/${callId}`),
    },
    vetUrl: () => Promise.resolve({ allowed: true, privateHosts: [] }),
    ...over,
  }
  const tools = new Map(createBrowserTools(deps).map((tool) => [tool.spec.name, tool]))
  const run = (name: string, input: unknown, c: ToolContext = ctx()) => {
    const tool = must(tools.get(name))
    return tool.run(tool.inputSchema.parse(input), c)
  }
  return { tools, run, page: used, spies, offers, turns }
}

describe('the browser tool set', () => {
  it('has seven tools, auto tier, with generated schemas', () => {
    const { tools } = setup()
    expect([...tools.keys()]).toEqual(BROWSER_TOOL_NAMES)
    expect(tools.size).toBeLessThanOrEqual(8)
    for (const tool of tools.values()) expect(tool.tier).toBe('auto')
  })

  it('validates references and addresses', () => {
    const { tools } = setup()
    const schema = (name: string) => must(tools.get(name)).inputSchema
    expect(schema('browser_open').safeParse({ url: 'ftp://x.test' }).success).toBe(false)
    expect(schema('browser_open').safeParse({ url: 'file:///etc/passwd' }).success).toBe(false)
    expect(schema('browser_click').safeParse({ ref: 'button' }).success).toBe(false)
    expect(schema('browser_click').safeParse({ ref: 'e12' }).success).toBe(true)
    expect(schema('browser_type').parse({ ref: 'e1', text: 'x' })).toMatchObject({ submit: false })
    expect(schema('browser_click').parse({ ref: 'e1' })).toEqual({ ref: 'e1', postAllowed: false })
    expect(schema('browser_read').parse({})).toMatchObject({ maxChars: 8000 })
  })
})

describe('browser_open', () => {
  it('opens a vetted address and tells the model to look at it', async () => {
    const { run, spies } = setup(undefined, {
      vetUrl: () => Promise.resolve({ allowed: true, privateHosts: ['192.168.1.5'] }),
    })
    const result = await run('browser_open', { url: 'https://shop.test/' })
    expect(result).toMatchObject({ ok: true, untrusted: true })
    expect(result.content).toContain('browser_snapshot')
    expect(spies.goto).toHaveBeenCalledWith(
      'https://shop.test/',
      ['192.168.1.5'],
      expect.any(AbortSignal),
    )
  })

  it('refuses an address the runtime refused, without opening anything', async () => {
    const { run, spies } = setup(undefined, {
      vetUrl: () => Promise.resolve({ allowed: false, reason: 'Local addresses are not opened' }),
    })
    const result = await run('browser_open', { url: 'http://10.0.0.1/' })
    expect(result).toMatchObject({ ok: false, error: { code: 'policy_denied' } })
    expect(spies.goto).not.toHaveBeenCalled()
  })

  it('reports a page that would not open, as untrusted', async () => {
    const page = fakePage({
      goto: () => Promise.resolve(no('Could not open https://x.test/ (net::ERR_FAILED).')),
    })
    const result = await setup(page).run('browser_open', { url: 'https://x.test/' })
    expect(result).toMatchObject({ ok: false, untrusted: true })
  })

  it('says the browser is missing, in the words the app uses', async () => {
    const missing = new SirusError(
      'unsupported',
      "The browser isn't installed. Turn it on in Settings › Web.",
    )
    const { run } = setup(undefined, {
      browser: { interactivePage: () => Promise.reject(missing), takeOffer: () => undefined },
    })
    const result = await run('browser_open', { url: 'https://x.test/' })
    expect(result).toMatchObject({ ok: false, error: { code: 'unsupported' } })
    expect(result.content).toContain("The browser isn't installed. Turn it on in Settings › Web.")
  })

  it('lets a real bug through as a throw', async () => {
    const { run } = setup(undefined, {
      browser: {
        interactivePage: () => Promise.reject(new TypeError('bug')),
        takeOffer: () => undefined,
      },
    })
    await expect(run('browser_open', { url: 'https://x.test/' })).rejects.toThrow('bug')
  })
})

describe('reading and acting', () => {
  it('snapshots', async () => {
    const result = await setup().run('browser_snapshot', {})
    expect(result).toMatchObject({
      ok: true,
      untrusted: true,
      content: expect.stringContaining('[e1] link') as string,
    })
  })

  it('works in the page of its own turn', async () => {
    const { run, turns } = setup()
    await run('browser_snapshot', {})
    await run('browser_click', { ref: 'e1' })
    expect(turns).toEqual(['turn-1', 'turn-1'])
  })

  it('clicks, types and selects with exactly the send the user approved for that call', async () => {
    const { run, spies, offers } = setup()
    const scope = { method: 'POST', host: 'shop.test' }
    offers.set('turn-1/call-1', scope)
    await run('browser_click', { ref: 'e1' })
    expect(spies.click).toHaveBeenLastCalledWith('e1', undefined)
    await run('browser_click', { ref: 'e1' }, ctx({ decision: 'ask', reasons: ['x'] }))
    expect(spies.click).toHaveBeenLastCalledWith('e1', scope)
    await run(
      'browser_type',
      { ref: 'e2', text: 'shoes', submit: true },
      ctx({ decision: 'ask', reasons: [] }),
    )
    expect(spies.type).toHaveBeenLastCalledWith('e2', 'shoes', true, scope)
    await run('browser_select', { ref: 'e3', value: 'Blue' })
    expect(spies.select).toHaveBeenLastCalledWith('e3', 'Blue', undefined)
    await run('browser_select', { ref: 'e3', value: 'Blue' }, ctx({ decision: 'ask', reasons: [] }))
    expect(spies.select).toHaveBeenLastCalledWith('e3', 'Blue', scope)
    expect((await run('browser_back', {})).ok).toBe(true)
  })

  it('reports a failed step as an untrusted error', async () => {
    const page = fakePage({ click: () => Promise.resolve(no('Stale.')) })
    expect(await setup(page).run('browser_click', { ref: 'e1' })).toMatchObject({
      ok: false,
      untrusted: true,
    })
  })

  it('reads the main text with its title and address, cut to the limit', async () => {
    const { run } = setup()
    const result = await run('browser_read', { maxChars: 500 })
    expect(result.content).toContain('# Shop')
    expect(result.content).toContain('URL: https://shop.test/')
    expect(result.content).toContain('Hello')
    expect(result.untrusted).toBe(true)
    const long = fakePage({
      html: () =>
        Promise.resolve(
          `<html><body><article>${'<p>word and more words here for length. </p>'.repeat(200)}</article></body></html>`,
        ),
    })
    expect((await setup(long).run('browser_read', { maxChars: 600 })).content).toContain(
      'The page continues',
    )
  })

  it('falls back to the visible text when the extractor finds little', async () => {
    const page = fakePage({
      html: () => Promise.resolve('<html><body><div id="root"></div></body></html>'),
      text: () => Promise.resolve('Rendered text that only exists after scripts ran. '.repeat(10)),
    })
    expect((await setup(page).run('browser_read', {})).content).toContain('Rendered text')
  })
})

describe('withBrowserPolicy', () => {
  const allow: PolicyGate = { decide: () => Promise.resolve({ action: 'run', reason: 'ok' }) }
  const input = { turnId: 'turn-9' } as TurnInput
  const tool = {} as ToolDefinition
  const call = (name: string, args: Record<string, unknown>): ToolCall => ({
    id: 'c',
    name,
    arguments: args,
  })
  const form = { method: 'post', action: 'https://pay.test/charge' }

  function view(
    element: ElementInfo | undefined,
    url: string | null = 'https://shop.test/checkout',
    blocked?: BlockedSend,
  ) {
    const offered: [string, string, SendScope | undefined][] = []
    const asked: string[] = []
    const v: BrowserPolicyView = {
      describe: (turnId) => {
        asked.push(turnId)
        return Promise.resolve(element)
      },
      currentUrl: () => url ?? undefined,
      lastBlockedSend: () => blocked,
      offer: (turnId, callId, scope) => {
        offered.push([turnId, callId, scope])
      },
    }
    return { v, offered, asked }
  }
  const gate = (element: ElementInfo | undefined, url?: string | null, blocked?: BlockedSend) => {
    const made = view(element, url, blocked)
    return { ...made, g: withBrowserPolicy(allow, made.v) }
  }
  const lines = (decision: { readonly lines?: readonly string[] | undefined }) =>
    decision.lines?.join('\n') ?? ''

  it('asks before typing with Enter, naming the field, the site and where the form goes', async () => {
    const field = elementInfo({ tag: 'input', label: 'Email', inForm: true, form })
    const { g, offered, asked } = gate(field)
    const decision = await g.decide(
      call('browser_type', { ref: 'e2', text: 'nick@example.com', submit: true }),
      tool,
      input,
    )
    expect(decision.action).toBe('ask')
    expect(lines(decision)).toContain('"Email" on shop.test')
    expect(lines(decision)).toContain('nick@example.com')
    expect(lines(decision)).toContain('pay.test (POST)')
    expect(asked).toEqual(['turn-9'])
    expect(offered).toEqual([['turn-9', 'c', { method: 'POST', host: 'pay.test' }]])
  })

  it('asks before typing into any field but a search box', async () => {
    const plain = await gate(elementInfo({ tag: 'input', label: 'Name' })).g.decide(
      call('browser_type', { ref: 'e2', text: 'Nick', submit: false }),
      tool,
      input,
    )
    expect(plain.action).toBe('ask')
    expect(lines(plain)).toContain('Types "Nick" into "Name" on shop.test')
    const unknown = await gate(undefined).g.decide(
      call('browser_type', { ref: 'e2', text: 'x' }),
      tool,
      input,
    )
    expect(lines(unknown)).toContain('into a field on shop.test')
    const search = await gate(elementInfo({ tag: 'input', searchField: true })).g.decide(
      call('browser_type', { ref: 'e2', text: 'shoes', submit: false }),
      tool,
      input,
    )
    expect(search.action).toBe('run')
    const searchEnter = await gate(
      elementInfo({ tag: 'input', searchField: true, searchForm: true }),
    ).g.decide(call('browser_type', { ref: 'e2', text: 'shoes', submit: true }), tool, input)
    expect(searchEnter.action).toBe('ask')
    expect(lines(searchEnter)).toContain('may send what is in it')
  })

  it('does not ask for a secret field: the page refuses it anyway', async () => {
    const decision = await gate(elementInfo({ tag: 'input', type: 'password' })).g.decide(
      call('browser_type', { ref: 'e2', text: 'x', submit: true }),
      tool,
      input,
    )
    expect(decision.action).toBe('run')
  })

  it('does not ask for links within the site, a search button, navigation or reading', async () => {
    const link = gate(elementInfo({ tag: 'a', linkUrl: 'https://shop.test/next' })).g
    const searchButton = gate(
      elementInfo({
        tag: 'button',
        inForm: true,
        searchForm: true,
        form: { method: 'get', action: 'https://shop.test/find' },
      }),
    ).g
    for (const [g, c] of [
      [link, call('browser_click', { ref: 'e1' })],
      [link, call('browser_click', { ref: 7 })],
      [searchButton, call('browser_click', { ref: 'e1' })],
      [link, call('browser_open', { url: 'https://a.test/' })],
      [link, call('browser_snapshot', {})],
      [gate(undefined).g, call('browser_click', { ref: 'e1' })],
    ] as const) {
      expect((await g.decide(c, tool, input)).action).toBe('run')
    }
  })

  it('asks before any button, naming where a form button sends', async () => {
    const submit = gate(elementInfo({ tag: 'button', inForm: true, form, label: 'Pay' }))
    const decision = await submit.g.decide(call('browser_click', { ref: 'e4' }), tool, input)
    expect(decision.action).toBe('ask')
    expect(lines(decision)).toContain('Sends the form on shop.test to pay.test (POST)')
    expect(submit.offered).toEqual([['turn-9', 'c', { method: 'POST', host: 'pay.test' }]])
    const button = gate(elementInfo({ tag: 'button', type: 'button', label: 'Show more' }))
    const plain = await button.g.decide(call('browser_click', { ref: 'e4' }), tool, input)
    expect(lines(plain)).toContain('Clicks a button "Show more" on shop.test')
    expect(button.offered).toEqual([['turn-9', 'c', undefined]])
    const away = await gate(elementInfo({ tag: 'a', linkUrl: 'https://other.test/' })).g.decide(
      call('browser_click', { ref: 'e4' }),
      tool,
      input,
    )
    expect(lines(away)).toContain('a link to another site (other.test)')
  })

  it('asks to let a retried click send what the page tried before, and only that', async () => {
    const blocked = { method: 'POST', host: 'api.shop.test', resourceType: 'XHR' }
    const retry = gate(elementInfo({ tag: 'button' }), 'https://shop.test/', blocked)
    const decision = await retry.g.decide(
      call('browser_click', { ref: 'e4', postAllowed: true }),
      tool,
      input,
    )
    expect(decision.action).toBe('ask')
    expect(lines(decision)).toContain('send data to api.shop.test (POST)')
    expect(retry.offered).toEqual([['turn-9', 'c', { method: 'POST', host: 'api.shop.test' }]])
    const nothing = gate(elementInfo({ tag: 'button' }))
    const unknown = await nothing.g.decide(
      call('browser_click', { ref: 'e4', postAllowed: true }),
      tool,
      input,
    )
    expect(unknown.action).toBe('ask')
    expect(nothing.offered).toEqual([['turn-9', 'c', undefined]])
  })

  it('names the page generically when there is none, and never lifts a block', async () => {
    const button = elementInfo({ tag: 'button', inForm: true, form })
    const noPage = await gate(button, null).g.decide(
      call('browser_click', { ref: 'e4' }),
      tool,
      input,
    )
    expect(lines(noPage)).toContain('on the page')
    const badUrl = await gate(button, 'not a url').g.decide(
      call('browser_click', { ref: 'e4' }),
      tool,
      input,
    )
    expect(lines(badUrl)).toContain('on the page')
    const blocking: PolicyGate = {
      decide: () => Promise.resolve({ action: 'block', reason: 'no' }),
    }
    const blocked = await withBrowserPolicy(blocking, view(undefined).v).decide(
      call('browser_type', { ref: 'e1', text: 'x', submit: true }),
      tool,
      input,
    )
    expect(blocked.action).toBe('block')
  })

  it('keeps the lines an inner rule already gave', async () => {
    const inner: PolicyGate = {
      decide: () => Promise.resolve({ action: 'ask', reason: 'r', lines: ['Reads x'] }),
    }
    const decision = await withBrowserPolicy(
      inner,
      view(elementInfo({ tag: 'button', inForm: true, form }), 'https://a.test/').v,
    ).decide(call('browser_click', { ref: 'e1' }), tool, input)
    expect(decision.lines).toContain('Reads x')
  })
})
