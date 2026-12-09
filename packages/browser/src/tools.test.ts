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
import type { ElementInfo } from './element-info.js'
import type { BrowserPage, PageResult } from './page.js'
import { withBrowserPolicy } from './policy.js'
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
  const deps: BrowserToolDeps = {
    browser: { interactivePage: () => Promise.resolve(used) },
    vetUrl: () => Promise.resolve({ allowed: true, privateHosts: [] }),
    ...over,
  }
  const tools = new Map(createBrowserTools(deps).map((tool) => [tool.spec.name, tool]))
  const run = (name: string, input: unknown, c: ToolContext = ctx()) => {
    const tool = must(tools.get(name))
    return tool.run(tool.inputSchema.parse(input), c)
  }
  return { tools, run, page: used, spies }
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
      browser: { interactivePage: () => Promise.reject(missing) },
    })
    const result = await run('browser_open', { url: 'https://x.test/' })
    expect(result).toMatchObject({ ok: false, error: { code: 'unsupported' } })
    expect(result.content).toContain("The browser isn't installed. Turn it on in Settings › Web.")
  })

  it('lets a real bug through as a throw', async () => {
    const { run } = setup(undefined, {
      browser: { interactivePage: () => Promise.reject(new TypeError('bug')) },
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

  it('clicks, types, selects and goes back, passing whether the user approved', async () => {
    const { run, spies } = setup()
    await run('browser_click', { ref: 'e1' })
    expect(spies.click).toHaveBeenLastCalledWith('e1', false)
    await run('browser_click', { ref: 'e1' }, ctx({ decision: 'ask', reasons: ['x'] }))
    expect(spies.click).toHaveBeenLastCalledWith('e1', true)
    await run(
      'browser_type',
      { ref: 'e2', text: 'shoes', submit: true },
      ctx({ decision: 'ask', reasons: [] }),
    )
    expect(spies.type).toHaveBeenLastCalledWith('e2', 'shoes', true, true)
    await run('browser_select', { ref: 'e3', value: 'Blue' })
    expect(spies.select).toHaveBeenLastCalledWith('e3', 'Blue', false)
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
  const input = { turnId: 't' } as TurnInput
  const tool = {} as ToolDefinition
  const call = (name: string, args: Record<string, unknown>): ToolCall => ({
    id: 'c',
    name,
    arguments: args,
  })
  const info = (over: Partial<ElementInfo>): ElementInfo => ({
    tag: 'button',
    type: 'submit',
    role: '',
    autocomplete: '',
    disabled: false,
    inForm: true,
    dataMethod: '',
    href: null,
    editable: false,
    ...over,
  })
  const gate = (
    element: ElementInfo | undefined,
    url: string | null = 'https://shop.test/checkout',
  ) =>
    withBrowserPolicy(allow, {
      describe: () => Promise.resolve(element),
      currentUrl: () => url ?? undefined,
    })

  it('asks before typing with Enter, naming the site and what is typed', async () => {
    const decision = await gate(undefined).decide(
      call('browser_type', { ref: 'e2', text: 'nick@example.com', submit: true }),
      tool,
      input,
    )
    expect(decision.action).toBe('ask')
    expect(decision.lines?.join('\n')).toContain('shop.test')
    expect(decision.lines?.join('\n')).toContain('nick@example.com')
  })

  it('does not ask for typing without Enter, plain clicks, navigation or reading', async () => {
    const g = gate(info({ type: 'button' }))
    for (const c of [
      call('browser_type', { ref: 'e2', text: 'x', submit: false }),
      call('browser_click', { ref: 'e1' }),
      call('browser_click', { ref: 7 }),
      call('browser_open', { url: 'https://a.test/' }),
      call('browser_snapshot', {}),
    ]) {
      expect((await g.decide(c, tool, input)).action).toBe('run')
    }
  })

  it('asks before clicking a submit button or a link that sends data', async () => {
    const submit = await gate(info({})).decide(call('browser_click', { ref: 'e4' }), tool, input)
    expect(submit).toMatchObject({
      action: 'ask',
      lines: expect.arrayContaining(['Clicks a submit button on shop.test']) as string[],
    })
    const link = await gate(
      info({ tag: 'a', type: '', inForm: false, dataMethod: 'delete', href: '/x' }),
    ).decide(call('browser_click', { ref: 'e4' }), tool, input)
    expect(link.action).toBe('ask')
  })

  it('names the page generically when there is none, and never lifts a block', async () => {
    const noPage = await gate(info({}), null).decide(
      call('browser_click', { ref: 'e4' }),
      tool,
      input,
    )
    expect(noPage.lines?.[0]).toContain('on the page')
    const badUrl = await gate(info({}), 'not a url').decide(
      call('browser_click', { ref: 'e4' }),
      tool,
      input,
    )
    expect(badUrl.lines?.[0]).toContain('on the page')
    const blocking: PolicyGate = {
      decide: () => Promise.resolve({ action: 'block', reason: 'no' }),
    }
    const blocked = await withBrowserPolicy(blocking, {
      describe: () => Promise.resolve(undefined),
      currentUrl: () => undefined,
    }).decide(call('browser_type', { ref: 'e1', text: 'x', submit: true }), tool, input)
    expect(blocked.action).toBe('block')
  })

  it('keeps the lines an inner rule already gave', async () => {
    const inner: PolicyGate = {
      decide: () => Promise.resolve({ action: 'ask', reason: 'r', lines: ['Reads x'] }),
    }
    const decision = await withBrowserPolicy(inner, {
      describe: () => Promise.resolve(info({})),
      currentUrl: () => 'https://a.test/',
    }).decide(call('browser_click', { ref: 'e1' }), tool, input)
    expect(decision.lines).toContain('Reads x')
  })
})
