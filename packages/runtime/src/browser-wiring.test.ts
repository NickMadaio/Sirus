import { PAGE_ORIGIN_LINE } from './url-provenance.js'
import { describe, expect, it, vi } from 'vitest'
import type { BrowserManager, BrowserPage, BrowserState } from '@sirus/browser'
import type { ToolCall, ToolDefinition, TurnInput } from '@sirus/contracts'
import { SirusCoreConfigSchema } from './config.js'
import { assemble } from './assemble.js'
import { toolsForSkill } from './skills.js'

function must<T>(value: T | undefined): T {
  if (value === undefined) throw new Error('expected a value')
  return value
}

const HOME = '/Users/tester'
const base = {
  runtime: { kind: 'ollama' as const, baseUrl: 'http://127.0.0.1:11434' },
  dataDir: `${HOME}/data`,
  workspaceRoots: [`${HOME}/work`],
  ddgs: false,
  search: {},
  keepAliveSeconds: 1800,
  allowColdLoad: false,
}

function fakeManager(state: BrowserState = { status: 'ready', version: '1' }) {
  const goto = vi.fn<
    (url: string, hosts: readonly string[]) => Promise<{ ok: true; message: string }>
  >(() => Promise.resolve({ ok: true, message: 'Opened.' }))
  const page = { url: () => 'https://shop.test/', goto } as unknown as BrowserPage
  const render = vi.fn<(url: string, signal?: AbortSignal) => Promise<string>>(() =>
    Promise.resolve('<html></html>'),
  )
  const close = vi.fn(() => Promise.resolve())
  const endTurn = vi.fn<(turnId: string) => Promise<void>>(() => Promise.resolve())
  const manager: BrowserManager = {
    state: () => state,
    status: () => state.status,
    subscribe: () => () => undefined,
    beginInstall: () => Promise.resolve(state),
    settled: () => Promise.resolve(),
    remove: () => Promise.resolve(),
    interactivePage: () => Promise.resolve(page),
    endTurn,
    render,
    describe: () => Promise.resolve(undefined),
    currentUrl: () => 'https://shop.test/',
    lastBlockedSend: () => undefined,
    offer: () => undefined,
    takeOffer: () => undefined,
    close,
  }
  return { manager, render, close, goto, endTurn }
}

function build(enabled: boolean, shared?: BrowserManager) {
  return assemble(
    { ...base, ...(enabled ? { browser: { enabled } } : {}) },
    {
      env: { HOME },
      realpath: (p) => p,
      fetch: () => Promise.reject(new Error('no network')),
      ...(shared === undefined ? {} : { browser: shared }),
    },
  )
}

const names = (tools: readonly ToolDefinition[]): string[] => tools.map((t) => t.spec.name)

describe('browser config', () => {
  it('is off unless turned on', () => {
    const parse = (extra: object) => SirusCoreConfigSchema.parse({ ...base, ...extra }).browser
    expect(parse({})).toBeUndefined()
    expect(parse({ browser: {} })).toEqual({ enabled: false })
    expect(parse({ browser: { enabled: true } })).toEqual({ enabled: true })
  })
})

describe('the browser tool set', () => {
  it('is offered only when the browser is on and installed', () => {
    expect(names(build(true, fakeManager().manager).kit.browser?.() ?? [])).toHaveLength(7)
    expect(build(true, fakeManager({ status: 'missing' }).manager).kit.browser?.()).toEqual([])
    expect(build(true, fakeManager({ status: 'downloading' }).manager).kit.browser?.()).toEqual([])
    expect(build(false, fakeManager().manager).kit.browser?.()).toEqual([])
  })

  it('goes to the research and computer skills, and chat gets only open and read', () => {
    const { kit } = build(true, fakeManager().manager)
    const has = (tools: readonly ToolDefinition[]) => names(tools).includes('browser_open')
    expect(has(toolsForSkill('research', kit).list())).toBe(true)
    expect(has(toolsForSkill('computer', kit, []).list())).toBe(true)
    expect(has(toolsForSkill('code', kit).list())).toBe(false)
    const chat = names(toolsForSkill('chat', kit).list())
    expect(chat).toEqual(expect.arrayContaining(['web_search', 'read_page', 'browser_open']))
    expect(chat).toContain('browser_read')
    for (const acting of ['browser_click', 'browser_type', 'browser_select', 'browser_snapshot']) {
      expect(chat).not.toContain(acting)
    }
    const off = build(false, fakeManager().manager).kit
    expect(names(toolsForSkill('chat', off).list())).not.toContain('browser_open')
    expect(names(toolsForSkill('chat', off).list())).toContain('web_search')
    expect(has(toolsForSkill('research', off).list())).toBe(false)
  })

  it('does not exist for a kit that was never given a browser list', () => {
    const { kit } = build(true, fakeManager().manager)
    const { browser, ...without } = kit
    expect(browser).toBeDefined()
    expect(names(toolsForSkill('research', without).list())).not.toContain('browser_open')
  })
})

describe('the render fallback', () => {
  it('is wired to the browser when it is on, and absent when off', async () => {
    const on = fakeManager()
    const signal = new AbortController().signal
    const assembly = build(true, on.manager)
    await assembly.browser.escalate?.('https://spa.test/', signal)
    expect(on.render).toHaveBeenCalledWith('https://spa.test/', signal)
    expect(build(false, fakeManager().manager).browser.escalate).toBeUndefined()
  })
})

describe('read_page with the browser', () => {
  const SHELL =
    '<html><head><title>App</title><script src="/a.js"></script><script src="/b.js"></script><script src="/c.js"></script></head><body><div id="root"></div></body></html>'
  const RENDERED = `<html><head><title>Rendered docs</title></head><body><article><h1>Rendered docs</h1>${'<p>Content that only appears after the scripts ran, long enough to count as a real article for the reader.</p>'.repeat(8)}</article></body></html>`
  const serve = (url: string) =>
    Promise.resolve(
      url.endsWith('/robots.txt')
        ? new Response('', { status: 404 })
        : new Response(SHELL, { status: 200, headers: { 'content-type': 'text/html' } }),
    )
  const reader = (manager: BrowserManager, enabled: boolean) =>
    assemble(
      { ...base, ...(enabled ? { browser: { enabled } } : {}) },
      {
        env: { HOME },
        realpath: (p) => p,
        fetch: serve,
        browser: manager,
        webClock: { now: () => 0, sleep: () => Promise.resolve() },
      },
    ).reader

  it('renders a JavaScript shell through the browser, once', async () => {
    const fake = fakeManager()
    fake.render.mockResolvedValue(RENDERED)
    const page = await reader(fake.manager, true).read('https://spa.test/app')
    expect(page).toMatchObject({ verdict: 'ok', layer: 'render', title: 'Rendered docs' })
    expect(fake.render).toHaveBeenCalledOnce()
  })

  it('falls back to the plain answer when the browser is not installed', async () => {
    const fake = fakeManager({ status: 'missing' })
    fake.render.mockRejectedValue(new Error("The browser isn't installed."))
    expect((await reader(fake.manager, true).read('https://spa.test/app')).verdict).toBe('js_shell')
  })

  it('never renders when the browser is off', async () => {
    const fake = fakeManager()
    expect((await reader(fake.manager, false).read('https://spa.test/app')).verdict).toBe(
      'js_shell',
    )
    expect(fake.render).not.toHaveBeenCalled()
  })
})

describe('the end of a turn', () => {
  it('closes the turn page through the kit', async () => {
    const shared = fakeManager()
    await build(true, shared.manager).browser.endTurn('turn-7')
    expect(shared.endTurn).toHaveBeenCalledWith('turn-7')
  })
})

describe('closing', () => {
  it('stops a browser the core made, but leaves a shared one running', async () => {
    const shared = fakeManager()
    await build(true, shared.manager).browser.close()
    expect(shared.close).not.toHaveBeenCalled()
    const own = build(true)
    const spy = vi.spyOn(own.browser.manager, 'close')
    await own.browser.close()
    expect(spy).toHaveBeenCalledOnce()
  })
})

describe('approvals for the browser', () => {
  const input = (turnId: string) => ({ turnId, cwd: `${HOME}/work` }) as unknown as TurnInput
  const call = (name: string, args: Record<string, unknown>): ToolCall => ({
    id: 'c',
    name,
    arguments: args,
  })
  function setup() {
    const assembly = build(true, fakeManager().manager)
    const tools = assembly.kit.browser?.() ?? []
    const tool = (name: string) => must(tools.find((t) => t.spec.name === name))
    const decide = (turn: string, name: string, args: Record<string, unknown>) =>
      assembly.policy.decide(call(name, args), tool(name), input(turn))
    return { assembly, decide, tool }
  }

  it('in ask mode, says where an unoffered address came from; every address asks there', async () => {
    const { assembly, tool } = setup()
    const decide = (turn: string, name: string, args: Record<string, unknown>) =>
      assembly
        .scoped({ roots: [`${HOME}/work`], confined: false })
        .policyFor('ask')
        .decide(call(name, args), tool(name), input(turn))
    assembly.provenance.begin('t1', 'look at https://typed.test/page')
    assembly.provenance.noteSearchResults('t1', ['https://found.test/'])
    const typed = await decide('t1', 'browser_open', { url: 'https://typed.test/page' })
    expect(typed.action).toBe('ask')
    expect(typed.lines ?? []).not.toContain(PAGE_ORIGIN_LINE)
    const unknown = await decide('t1', 'browser_open', { url: 'https://link-from-page.test/' })
    expect(unknown.action).toBe('ask')
    expect(unknown.lines).toContain(PAGE_ORIGIN_LINE)
  })

  it('asks to open an address nobody offered in the default mode, but not one a search showed', async () => {
    const { assembly, decide } = setup()
    assembly.provenance.begin('t1', 'hello')
    assembly.provenance.noteSearchResults('t1', ['https://found.test/'])
    const unknown = await decide('t1', 'browser_open', { url: 'https://made-up.test/' })
    expect(unknown.action).toBe('ask')
    const found = await decide('t1', 'browser_open', { url: 'https://found.test/' })
    expect(found.action).toBe('run')
  })

  it('asks before typing into a field it cannot see is a search box, and never for reading', async () => {
    const { decide } = setup()
    expect(
      (await decide('t1', 'browser_type', { ref: 'e1', text: 'hi', submit: true })).action,
    ).toBe('ask')
    expect(
      (await decide('t1', 'browser_type', { ref: 'e1', text: 'hi', submit: false })).action,
    ).toBe('ask')
    expect((await decide('t1', 'browser_snapshot', {})).action).toBe('run')
    expect((await decide('t1', 'browser_read', {})).action).toBe('run')
  })

  it('protects the browser folder: no writes, and reads ask', async () => {
    const assembly = build(true, fakeManager().manager)
    const write = must(assembly.kit.coding.find((t) => t.spec.name === 'write_file'))
    const path = `${HOME}/data/browser/profile/Cookies`
    const decision = await assembly.policy.decide(
      call('write_file', { path, content: 'x' }),
      write,
      input('t'),
    )
    expect(decision.action).toBe('block')
  })

  it('vets addresses: public ones open, private ones only when the user typed them', async () => {
    const fake = fakeManager()
    const assembly = build(true, fake.manager)
    const open = must(assembly.kit.browser?.().find((t) => t.spec.name === 'browser_open'))
    assembly.provenance.begin('t2', 'open http://192.168.1.5:8080/admin please')
    const run = (url: string) =>
      open.run({ url }, { turnId: 't2', signal: new AbortController().signal } as never)
    expect((await run('https://public.test/')).ok).toBe(true)
    expect(fake.goto).toHaveBeenLastCalledWith('https://public.test/', [], expect.anything())
    expect((await run('http://192.168.1.5:8080/admin')).ok).toBe(true)
    expect(fake.goto).toHaveBeenLastCalledWith(
      'http://192.168.1.5:8080/admin',
      ['192.168.1.5'],
      expect.anything(),
    )
    const refused = await run('http://192.168.1.9/')
    expect(refused).toMatchObject({ ok: false, error: { code: 'policy_denied' } })
    expect(refused.content).toContain('only when you type it yourself')
    expect((await run('http://localhost:3000/')).ok).toBe(false)
    expect(fake.goto).toHaveBeenCalledTimes(2)
  })
})
