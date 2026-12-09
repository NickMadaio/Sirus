import { describe, expect, it } from 'vitest'
import { createCdpClient } from './cdp-client.js'
import { axNode, createFakeBrowser, type FakeBrowser } from './fake-cdp.js'
import { createPage, type BrowserPage, type PageTiming } from './page.js'
import { createRequestGuard } from './request-guard.js'

const SESSION = 's1'
const TIMING: PageTiming = {
  settleDelayMs: 0,
  pollMs: 50,
  quietMs: 100,
  navigationTimeoutMs: 1_000,
  actionTimeoutMs: 1_000,
}

const TREE = {
  nodes: [
    axNode('1', 'RootWebArea', 'Shop', { childIds: ['2', '3', '4'] }),
    axNode('2', 'link', 'Cart', { backendDOMNodeId: 20, parentId: '1' }),
    axNode('3', 'textbox', 'Search', { backendDOMNodeId: 30, parentId: '1' }),
    axNode('4', 'button', 'Buy', { backendDOMNodeId: 40, parentId: '1' }),
  ],
}

interface Setup {
  readonly fake: FakeBrowser
  readonly page: BrowserPage
  readonly blocks: () => readonly string[]
}

interface Elements {
  info?: Record<string, unknown>
  measure?: Record<string, unknown>
  select?: unknown
}

async function setup(elements: Elements = {}, vet: Record<string, string> = {}): Promise<Setup> {
  const fake = createFakeBrowser()
  let clock = 0
  const guard = createRequestGuard({
    vetHost: (host) => Promise.resolve(vet[host]),
    now: () => clock,
  })
  fake.handle('Runtime.evaluate', (params) => ({
    result: { value: params.expression === 'document.title' ? 'Shop' : '<html>x</html>' },
  }))
  fake.handle('Accessibility.getFullAXTree', TREE)
  fake.handle('DOM.resolveNode', { object: { objectId: 'obj-1' } })
  fake.handle('Runtime.callFunctionOn', (params) => {
    const source = String(params.functionDeclaration)
    if (source.includes('tagName') && source.includes('autocomplete')) {
      return {
        result: {
          value: elements.info ?? {
            tag: 'button',
            type: '',
            role: '',
            autocomplete: '',
            disabled: false,
            inForm: false,
            dataMethod: '',
            href: null,
            editable: false,
          },
        },
      }
    }
    if (source.includes('getBoundingClientRect')) {
      return { result: { value: elements.measure ?? { x: 10, y: 20, w: 50, h: 20 } } }
    }
    if (source.includes('options'))
      return { result: { value: elements.select ?? { ok: true, label: 'Blue' } } }
    return { result: { value: true } }
  })
  fake.handle('Page.getNavigationHistory', {
    currentIndex: 1,
    entries: [
      { id: 7, url: 'https://shop.test/' },
      { id: 8, url: 'https://shop.test/cart' },
    ],
  })
  const client = createCdpClient(fake.transport)
  const page = await createPage({
    client,
    sessionId: SESSION,
    targetId: 't1',
    guard,
    userAgent: 'Chrome/131',
    sleep: (ms) => {
      clock += ms
      return Promise.resolve()
    },
    now: () => clock,
    timing: TIMING,
  })
  return { fake, page, blocks: () => guard.takeBlocks() }
}

const methods = (fake: FakeBrowser): string[] => fake.sent.map((c) => c.method)

describe('createPage', () => {
  it('turns on the domains it needs, including request interception and the user agent', async () => {
    const { fake } = await setup()
    expect(methods(fake)).toEqual(
      expect.arrayContaining([
        'Page.enable',
        'DOM.enable',
        'Accessibility.enable',
        'Page.setLifecycleEventsEnabled',
        'Emulation.setDeviceMetricsOverride',
        'Emulation.setUserAgentOverride',
        'Fetch.enable',
      ]),
    )
    expect(fake.sent.every((c) => c.sessionId === SESSION)).toBe(true)
  })

  it('answers every paused request through the guard', async () => {
    const { fake } = await setup({}, { 'intranet.test': 'is private' })
    fake.emit(
      'Fetch.requestPaused',
      {
        requestId: 'a',
        request: { url: 'https://ok.test/', method: 'GET' },
        resourceType: 'Image',
      },
      SESSION,
    )
    fake.emit(
      'Fetch.requestPaused',
      {
        requestId: 'b',
        request: { url: 'http://intranet.test/', method: 'GET' },
        resourceType: 'XHR',
      },
      SESSION,
    )
    fake.emit(
      'Fetch.requestPaused',
      { requestId: 'c', request: { url: 'https://other-page.test/', method: 'GET' } },
      'another-session',
    )
    fake.emit('Fetch.requestPaused', { bad: true }, SESSION)
    await new Promise((resolve) => setTimeout(resolve, 5))
    const answers = fake.sent.filter(
      (c) => c.method.startsWith('Fetch.') && c.method !== 'Fetch.enable',
    )
    expect(answers.map((c) => [c.method, c.params.requestId])).toEqual([
      ['Fetch.continueRequest', 'a'],
      ['Fetch.failRequest', 'b'],
    ])
  })

  it('opens an address, waits for it to load and reports the title', async () => {
    const { fake, page } = await setup()
    fake.handle('Page.navigate', () => {
      fake.emit('Page.frameStartedLoading', { frameId: 'f' }, SESSION)
      fake.emit('Page.frameNavigated', { frame: { id: 'f', url: 'https://shop.test/' } }, SESSION)
      fake.emit('Page.frameStoppedLoading', { frameId: 'f' }, SESSION)
      fake.emit('Page.lifecycleEvent', { name: 'networkIdle' }, SESSION)
      return {}
    })
    const result = await page.goto('https://shop.test/', [])
    expect(result).toEqual({ ok: true, message: 'Opened https://shop.test/ ("Shop").' })
    expect(page.url()).toBe('https://shop.test/')
  })

  it('reports what the guard blocked when a navigation fails', async () => {
    const { fake, page } = await setup({}, { 'intranet.test': 'is a private-network address' })
    fake.handle('Page.navigate', async () => {
      fake.emit(
        'Fetch.requestPaused',
        {
          requestId: 'a',
          request: { url: 'http://intranet.test/', method: 'GET' },
          resourceType: 'Document',
        },
        SESSION,
      )
      await new Promise((resolve) => setTimeout(resolve, 5))
      return { errorText: 'net::ERR_BLOCKED_BY_CLIENT' }
    })
    const blocked = await page.goto('http://intranet.test/', [])
    expect(blocked).toEqual({
      ok: false,
      message: 'intranet.test was not opened: is a private-network address.',
    })
    fake.handle('Page.navigate', { errorText: 'net::ERR_NAME_NOT_RESOLVED' })
    expect(await page.goto('https://nope.test/', [])).toEqual({
      ok: false,
      message: 'Could not open https://nope.test/ (net::ERR_NAME_NOT_RESOLVED).',
    })
  })

  it('waits only up to the limit for a page that never settles, and stops at once when cancelled', async () => {
    const { fake, page } = await setup()
    fake.handle('Page.navigate', () => {
      fake.emit('Page.frameStartedLoading', { frameId: 'f' }, SESSION)
      return {}
    })
    expect((await page.goto('https://slow.test/', [])).ok).toBe(true)
    const controller = new AbortController()
    controller.abort()
    expect((await page.goto('https://slow.test/', [], controller.signal)).ok).toBe(true)
  })

  it('takes snapshots with stable refs, then shows only what changed', async () => {
    const { page } = await setup()
    const first = await page.snapshot()
    expect(first).toContain('Page: Shop')
    expect(first).toContain('[e1] link "Cart"')
    expect(first).toContain('[e3] button "Buy"')
    expect(await page.snapshot()).toContain('No changes since the last snapshot.')
  })

  it('forgets refs when the page navigates to a new document', async () => {
    const { fake, page } = await setup()
    await page.snapshot()
    fake.emit('Page.frameNavigated', { frame: { id: 'f', url: 'https://shop.test/next' } }, SESSION)
    fake.emit(
      'Page.frameNavigated',
      { frame: { id: 'sub', url: 'https://ad.test/', parentId: 'f' } },
      SESSION,
    )
    fake.emit('Page.navigatedWithinDocument', { url: 'https://shop.test/next#top' }, SESSION)
    expect(page.url()).toBe('https://shop.test/next#top')
    expect(await page.describe('e1')).toBeUndefined()
    expect(await page.click('e1', false)).toMatchObject({
      ok: false,
      message: expect.stringContaining('not on the page') as string,
    })
  })

  it('clicks with real mouse events and reports where it ended up', async () => {
    const { fake, page } = await setup()
    await page.snapshot()
    const result = await page.click('e3', false)
    expect(result).toEqual({ ok: true, message: 'Clicked e3. Now at about:blank.' })
    expect(
      fake.sent.filter((c) => c.method === 'Input.dispatchMouseEvent').map((c) => c.params.type),
    ).toEqual(['mouseMoved', 'mousePressed', 'mouseReleased'])
  })

  it('clicks an element with no size through the page, and says so when it is gone', async () => {
    const { fake, page } = await setup({ measure: { x: 0, y: 0, w: 0, h: 0 } })
    await page.snapshot()
    expect((await page.click('e1', false)).ok).toBe(true)
    expect(fake.sent.some((c) => c.method === 'Input.dispatchMouseEvent')).toBe(false)
    fake.handle('DOM.resolveNode', () => {
      throw new Error('No node')
    })
    expect(await page.click('e1', false)).toMatchObject({ ok: false })
    fake.handle('DOM.resolveNode', { object: {} })
    expect(await page.click('e1', false)).toMatchObject({ ok: false })
  })

  it('lets a form submission through only when the user approved it', async () => {
    const { fake, page } = await setup()
    await page.snapshot()
    const submit = (): void => {
      fake.emit(
        'Fetch.requestPaused',
        {
          requestId: 'p',
          request: { url: 'https://shop.test/buy', method: 'POST' },
          resourceType: 'Document',
        },
        SESSION,
      )
    }
    fake.handle('Input.dispatchMouseEvent', (params) => {
      if (params.type === 'mouseReleased') submit()
      return {}
    })
    const refused = await page.click('e3', false)
    expect(refused.message).toContain('blocked because you did not approve it')
    expect(fake.sent.filter((c) => c.method === 'Fetch.failRequest')).toHaveLength(1)
    const allowed = await page.click('e3', true)
    expect(allowed.message).not.toContain('blocked')
    expect(fake.sent.filter((c) => c.method === 'Fetch.continueRequest')).toHaveLength(1)
  })

  it('types text, optionally pressing Enter, and clears a field with empty text', async () => {
    const { fake, page } = await setup({
      info: {
        tag: 'input',
        type: 'text',
        role: '',
        autocomplete: '',
        disabled: false,
        inForm: true,
        dataMethod: '',
        href: null,
        editable: false,
      },
    })
    await page.snapshot()
    expect(await page.type('e2', 'shoes', false, false)).toEqual({
      ok: true,
      message: 'Typed into e2.',
    })
    expect(fake.sent.find((c) => c.method === 'Input.insertText')?.params.text).toBe('shoes')
    const sent = await page.type('e2', 'boots', true, true)
    expect(sent.message).toContain('pressed Enter')
    expect(
      fake.sent.filter((c) => c.method === 'Input.dispatchKeyEvent').map((c) => c.params.type),
    ).toEqual(['keyDown', 'keyUp'])
    const before = fake.sent.filter((c) => c.method === 'Input.insertText').length
    expect((await page.type('e2', '', false, false)).ok).toBe(true)
    expect(fake.sent.filter((c) => c.method === 'Input.insertText')).toHaveLength(before)
  })

  it('never types into a password field, and fails on a ref it does not know', async () => {
    const { fake, page } = await setup({
      info: {
        tag: 'input',
        type: 'password',
        role: '',
        autocomplete: '',
        disabled: false,
        inForm: true,
        dataMethod: '',
        href: null,
        editable: false,
      },
    })
    await page.snapshot()
    const refused = await page.type('e2', 'hunter2', false, false)
    expect(refused).toMatchObject({
      ok: false,
      message: expect.stringContaining('never types into password') as string,
    })
    expect(fake.sent.some((c) => c.method === 'Input.insertText')).toBe(false)
    expect(await page.type('e99', 'x', false, false)).toMatchObject({ ok: false })
  })

  it('chooses an option, and lists the options when it is not found', async () => {
    const { page, fake } = await setup()
    await page.snapshot()
    expect(await page.select('e2', 'Blue', false)).toMatchObject({
      ok: true,
      message: expect.stringContaining('Chose "Blue"') as string,
    })
    fake.handle('Runtime.callFunctionOn', {
      result: { value: { ok: false, reason: 'No such option.', options: ['Red', 'Green'] } },
    })
    expect(await page.select('e2', 'Pink', false)).toEqual({
      ok: false,
      message: 'No such option. Options: Red, Green.',
    })
    fake.handle('Runtime.callFunctionOn', {
      result: { value: { ok: false, reason: 'That element is not a drop-down list.' } },
    })
    expect((await page.select('e2', 'x', false)).message).toBe(
      'That element is not a drop-down list.',
    )
    fake.handle('Runtime.callFunctionOn', { result: { value: 5 } })
    expect((await page.select('e2', 'x', false)).message).toBe('The page did not answer.')
    expect(await page.select('e99', 'x', false)).toMatchObject({ ok: false })
  })

  it('goes back one step, and says when there is nothing earlier', async () => {
    const { fake, page } = await setup()
    expect((await page.back()).ok).toBe(true)
    expect(fake.sent.find((c) => c.method === 'Page.navigateToHistoryEntry')?.params.entryId).toBe(
      7,
    )
    fake.handle('Page.getNavigationHistory', {
      currentIndex: 0,
      entries: [{ id: 1, url: 'about:blank' }],
    })
    expect(await page.back()).toEqual({ ok: false, message: 'There is no earlier page.' })
  })

  it('returns the page source and text, declines dialogs and closes its target', async () => {
    const { fake, page } = await setup()
    expect(await page.html()).toBe('<html>x</html>')
    fake.handle('Runtime.evaluate', { result: { value: 42 } })
    expect(await page.html()).toBe('')
    expect(await page.text()).toBe('')
    fake.emit('Page.javascriptDialogOpening', {}, SESSION)
    await new Promise((resolve) => setTimeout(resolve, 5))
    expect(fake.sent.find((c) => c.method === 'Page.handleJavaScriptDialog')?.params.accept).toBe(
      false,
    )
    await page.close()
    expect(fake.sent.at(-1)).toMatchObject({
      method: 'Target.closeTarget',
      params: { targetId: 't1' },
    })
    expect(fake.sent.at(-1)?.sessionId).toBeUndefined()
  })
})
