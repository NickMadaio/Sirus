import { describe, expect, it } from 'vitest'
import { createCdpClient } from './cdp-client.js'
import { axNode, createFakeBrowser, type FakeBrowser } from './fake-cdp.js'
import { createPage, type BrowserPage, type PageTiming } from './page.js'
import { createRequestGuard } from './request-guard.js'
import type { ElementInfo } from './element-info.js'
import { elementInfo } from './test-elements.js'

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
  info?: Partial<ElementInfo>
  active?: unknown
  measure?: Record<string, unknown>
  select?: unknown
}

interface Network {
  allowed: readonly string[]
  refusals: string[]
}

async function setup(
  elements: Elements = {},
  vet: Record<string, string> = {},
  extra: { isSecretText?: (text: string) => Promise<boolean> } = {},
): Promise<Setup & { network: Network }> {
  const fake = createFakeBrowser()
  let clock = 0
  const guard = createRequestGuard({
    vetHost: (host) => Promise.resolve(vet[host]),
    now: () => clock,
  })
  const network: Network = { allowed: [], refusals: [] }
  fake.handle('Runtime.evaluate', (params) => ({
    result: { value: params.expression === 'document.title' ? 'Shop' : '<html>x</html>' },
  }))
  fake.handle('Accessibility.getFullAXTree', TREE)
  fake.handle('DOM.resolveNode', { object: { objectId: 'obj-1' } })
  fake.handle('Runtime.callFunctionOn', (params) => {
    const source = String(params.functionDeclaration)
    const info = elementInfo(elements.info ?? { tag: 'button' })
    if (source.includes('activeElement')) {
      return { result: { value: elements.active ?? { same: true, info } } }
    }
    if (source.includes('tagName') && source.includes('autocomplete')) {
      return { result: { value: info } }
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
    network: {
      port: 4100,
      credentials: { username: 'u', password: 'p' },
      allowHosts: (hosts) => {
        network.allowed = hosts
      },
      takeRefusals: () => network.refusals.splice(0),
    },
    userAgent: 'Chrome/131',
    sleep: (ms) => {
      clock += ms
      return Promise.resolve()
    },
    now: () => clock,
    timing: TIMING,
    isSecretText: extra.isSecretText,
  })
  return { fake, page, blocks: () => guard.takeBlocks(), network }
}

/** A request from the page's top frame (its frame id is the target id). */
const paused = (
  fake: FakeBrowser,
  requestId: string,
  url: string,
  method: string,
  resourceType: string,
  frameId = 't1',
) => {
  fake.emit(
    'Fetch.requestPaused',
    { requestId, frameId, request: { url, method }, resourceType },
    SESSION,
  )
}

const methods = (fake: FakeBrowser): string[] => fake.sent.map((c) => c.method)

describe('createPage', () => {
  it('turns on the domains it needs, guards requests, then lets the page run', async () => {
    const { fake } = await setup()
    expect(methods(fake)).toEqual([
      'Page.enable',
      'DOM.enable',
      'Accessibility.enable',
      'Page.setLifecycleEventsEnabled',
      'Emulation.setDeviceMetricsOverride',
      'Emulation.setUserAgentOverride',
      'Fetch.enable',
      'Network.setBypassServiceWorker',
      'Target.setAutoAttach',
      'Runtime.runIfWaitingForDebugger',
    ])
    expect(fake.sent.find((c) => c.method === 'Fetch.enable')?.params.handleAuthRequests).toBe(true)
    expect(fake.sent.find((c) => c.method === 'Target.setAutoAttach')?.params).toEqual({
      autoAttach: true,
      waitForDebuggerOnStart: true,
      flatten: true,
    })
    expect(fake.sent.every((c) => c.sessionId === SESSION)).toBe(true)
  })

  it('answers every paused request through the guard', async () => {
    const { fake } = await setup({}, { 'intranet.test': 'is private' })
    paused(fake, 'a', 'https://ok.test/', 'GET', 'Image')
    paused(fake, 'b', 'http://intranet.test/', 'GET', 'XHR')
    paused(fake, 'p', 'https://ok.test/collect', 'POST', 'Fetch')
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
    const byId = answers.map((c) => [String(c.params.requestId), c.method]).sort()
    expect(byId).toEqual([
      ['a', 'Fetch.continueRequest'],
      ['b', 'Fetch.failRequest'],
      ['p', 'Fetch.failRequest'],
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

  it('lets the proxy reach the private hosts the user typed, and reports what it refused', async () => {
    const { fake, page, network } = await setup()
    fake.handle('Page.navigate', () => {
      network.refusals.push(
        '127.0.0.1 was not reached: 127.0.0.1 is a local or private-network address.',
      )
      return {}
    })
    const result = await page.goto('http://192.168.1.5/', ['192.168.1.5'])
    expect(network.allowed).toEqual(['192.168.1.5'])
    expect(result.message).toContain('127.0.0.1 was not reached')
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
    const { page, fake } = await setup()
    const first = await page.snapshot()
    expect(fake.sent.find((c) => c.method === 'Accessibility.getFullAXTree')?.params).toEqual({
      depth: 60,
    })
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
    expect(await page.click('e1')).toMatchObject({
      ok: false,
      message: expect.stringContaining('not on the page') as string,
    })
  })

  it('clicks with real mouse events and reports where it ended up', async () => {
    const { fake, page } = await setup()
    await page.snapshot()
    const result = await page.click('e3')
    expect(result).toEqual({ ok: true, message: 'Clicked e3. Now at about:blank.' })
    expect(
      fake.sent.filter((c) => c.method === 'Input.dispatchMouseEvent').map((c) => c.params.type),
    ).toEqual(['mouseMoved', 'mousePressed', 'mouseReleased'])
  })

  it('clicks an element with no size through the page, and says so when it is gone', async () => {
    const { fake, page } = await setup({ measure: { x: 0, y: 0, w: 0, h: 0 } })
    await page.snapshot()
    expect((await page.click('e1')).ok).toBe(true)
    expect(fake.sent.some((c) => c.method === 'Input.dispatchMouseEvent')).toBe(false)
    fake.handle('DOM.resolveNode', () => {
      throw new Error('No node')
    })
    expect(await page.click('e1')).toMatchObject({ ok: false })
    fake.handle('DOM.resolveNode', { object: {} })
    expect(await page.click('e1')).toMatchObject({ ok: false })
  })

  it('lets a form submission through only when the user approved exactly it', async () => {
    const { fake, page } = await setup({
      info: {
        tag: 'button',
        inForm: true,
        form: { method: 'post', action: 'https://shop.test/buy' },
      },
    })
    await page.snapshot()
    fake.handle('Input.dispatchMouseEvent', (params) => {
      if (params.type === 'mouseReleased')
        paused(fake, 'p', 'https://shop.test/buy', 'POST', 'Document')
      return {}
    })
    const refused = await page.click('e3')
    expect(refused.ok).toBe(false)
    expect(refused.message).toContain('postAllowed: true')
    expect(page.lastBlockedSend()).toEqual({
      method: 'POST',
      host: 'shop.test',
      resourceType: 'Document',
    })
    expect(fake.sent.filter((c) => c.method === 'Fetch.failRequest')).toHaveLength(1)
    const elsewhere = await page.click('e3', { method: 'POST', host: 'other.test' })
    expect(elsewhere.ok).toBe(false)
    const allowed = await page.click('e3', { method: 'POST', host: 'shop.test' })
    expect(allowed).toMatchObject({ ok: true })
    expect(fake.sent.filter((c) => c.method === 'Fetch.continueRequest')).toHaveLength(1)
  })

  it('tells the model to ask when a click makes the page POST in the background', async () => {
    const { fake, page } = await setup({ info: { tag: 'button', label: 'Add to cart' } })
    await page.snapshot()
    fake.handle('Input.dispatchMouseEvent', (params) => {
      if (params.type === 'mouseReleased') {
        paused(fake, 'x', 'https://api.shop.test/cart', 'POST', 'XHR')
      }
      return {}
    })
    const result = await page.click('e3')
    expect(result).toEqual({
      ok: false,
      message: expect.stringContaining(
        'The page tried to send data; ask the user first.',
      ) as string,
    })
    expect(result.message).toContain('POST to api.shop.test')
  })

  it('blocks analytics beacons quietly, and only notes them', async () => {
    const { fake, page } = await setup({ info: { tag: 'a', linkUrl: 'https://shop.test/next' } })
    await page.snapshot()
    fake.handle('Input.dispatchMouseEvent', (params) => {
      if (params.type === 'mouseReleased') {
        paused(fake, 'b', 'https://stats.test/collect', 'POST', 'Ping')
      }
      return {}
    })
    const result = await page.click('e1')
    expect(result.ok).toBe(true)
    expect(result.message).toContain('Background reports to stats.test were blocked.')
  })

  it('treats a GET form sent to another path as a submission, but lets a search form go', async () => {
    const { fake, page } = await setup({
      info: {
        tag: 'button',
        inForm: true,
        form: { method: 'get', action: 'https://shop.test/find' },
      },
    })
    await page.snapshot()
    fake.handle('Input.dispatchMouseEvent', (params) => {
      if (params.type !== 'mouseReleased') return {}
      fake.emit(
        'Page.frameRequestedNavigation',
        { frameId: 't1', reason: 'formSubmissionGet', url: 'https://shop.test/find?q=x#r' },
        SESSION,
      )
      paused(fake, 'g', 'https://shop.test/find?q=x', 'GET', 'Document')
      return {}
    })
    const refused = await page.click('e3')
    expect(refused.ok).toBe(false)
    expect(refused.message).toContain('GET to shop.test')
    const search = await setup({
      info: {
        tag: 'button',
        inForm: true,
        searchForm: true,
        form: { method: 'get', action: 'https://shop.test/find' },
      },
    })
    await search.page.snapshot()
    search.fake.handle('Input.dispatchMouseEvent', (params) => {
      if (params.type !== 'mouseReleased') return {}
      search.fake.emit(
        'Page.frameRequestedNavigation',
        { frameId: 't1', reason: 'formSubmissionGet', url: 'https://shop.test/find?q=x' },
        SESSION,
      )
      search.fake.emit(
        'Page.frameRequestedNavigation',
        { frameId: 'child', reason: 'formSubmissionGet', url: 'https://ad.test/' },
        SESSION,
      )
      paused(search.fake, 'g', 'https://shop.test/find?q=x', 'GET', 'Document')
      return {}
    })
    expect((await search.page.click('e3')).ok).toBe(true)
  })

  it('types text, optionally pressing Enter, and clears a field with empty text', async () => {
    const { fake, page } = await setup({ info: { tag: 'input', type: 'text', inForm: true } })
    await page.snapshot()
    expect(await page.type('e2', 'shoes', false)).toEqual({ ok: true, message: 'Typed into e2.' })
    expect(fake.sent.find((c) => c.method === 'Input.insertText')?.params.text).toBe('shoes')
    const sent = await page.type('e2', 'boots', true, { method: 'GET', host: 'shop.test' })
    expect(sent.message).toContain('pressed Enter')
    expect(
      fake.sent.filter((c) => c.method === 'Input.dispatchKeyEvent').map((c) => c.params.type),
    ).toEqual(['keyDown', 'keyUp'])
    const before = fake.sent.filter((c) => c.method === 'Input.insertText').length
    expect((await page.type('e2', '', false)).ok).toBe(true)
    expect(fake.sent.filter((c) => c.method === 'Input.insertText')).toHaveLength(before)
  })

  it('tells the model to ask when typing makes the page send something', async () => {
    const { fake, page } = await setup({ info: { tag: 'input', type: 'text' } })
    await page.snapshot()
    fake.handle('Input.insertText', () => {
      paused(fake, 'k', 'https://keys.test/log', 'POST', 'Fetch')
      return {}
    })
    const result = await page.type('e2', 'hello', false)
    expect(result.ok).toBe(false)
    expect(result.message).toContain('The page tried to send data; ask the user first.')
  })

  it('never types into a password field, and fails on a ref it does not know', async () => {
    const { fake, page } = await setup({ info: { tag: 'input', type: 'password', inForm: true } })
    await page.snapshot()
    const refused = await page.type('e2', 'hunter2', false)
    expect(refused).toMatchObject({
      ok: false,
      message: expect.stringContaining('never types into password') as string,
    })
    expect(fake.sent.some((c) => c.method === 'Input.insertText')).toBe(false)
    expect(await page.type('e99', 'x', false)).toMatchObject({ ok: false })
  })

  it('checks the focus again before typing: refuses when it moved, or landed on a secret field', async () => {
    const moved = await setup({
      info: { tag: 'input', type: 'text' },
      active: { same: false, info: elementInfo({ tag: 'input', type: 'text' }) },
    })
    await moved.page.snapshot()
    expect((await moved.page.type('e2', 'x', false)).message).toContain('moved the cursor')
    const swapped = await setup({
      info: { tag: 'input', type: 'text' },
      active: { same: true, info: elementInfo({ tag: 'input', name: 'otp' }) },
    })
    await swapped.page.snapshot()
    expect((await swapped.page.type('e2', 'x', false)).message).toContain('never types')
    const silent = await setup({ info: { tag: 'input', type: 'text' }, active: 'nonsense' })
    await silent.page.snapshot()
    expect((await silent.page.type('e2', 'x', false)).ok).toBe(false)
    for (const rig of [moved, swapped, silent]) {
      expect(rig.fake.sent.some((c) => c.method === 'Input.insertText')).toBe(false)
    }
  })

  it('never types a key SIRUS keeps in the keychain', async () => {
    const { fake, page } = await setup(
      { info: { tag: 'input', type: 'text' } },
      {},
      { isSecretText: (text) => Promise.resolve(text === 'sk-live-123') },
    )
    await page.snapshot()
    expect((await page.type('e2', 'sk-live-123', false)).message).toContain('keychain')
    expect(fake.sent.some((c) => c.method === 'Input.insertText')).toBe(false)
    expect((await page.type('e2', 'hello', false)).ok).toBe(true)
  })

  it('chooses an option, and lists the options when it is not found', async () => {
    const { page, fake } = await setup()
    await page.snapshot()
    expect(await page.select('e2', 'Blue')).toMatchObject({
      ok: true,
      message: expect.stringContaining('Chose "Blue"') as string,
    })
    fake.handle('Runtime.callFunctionOn', {
      result: { value: { ok: false, reason: 'No such option.', options: ['Red', 'Green'] } },
    })
    expect(await page.select('e2', 'Pink')).toEqual({
      ok: false,
      message: 'No such option. Options: Red, Green.',
    })
    fake.handle('Runtime.callFunctionOn', {
      result: { value: { ok: false, reason: 'That element is not a drop-down list.' } },
    })
    expect((await page.select('e2', 'x')).message).toBe('That element is not a drop-down list.')
    fake.handle('Runtime.callFunctionOn', { result: { value: 5 } })
    expect((await page.select('e2', 'x')).message).toBe('The page did not answer.')
    expect(await page.select('e99', 'x')).toMatchObject({ ok: false })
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
    const asked = fake.sent.filter((c) => c.method === 'Runtime.evaluate').at(-1)
    expect(String(asked?.params.expression)).toContain('.slice(0, 5000000)')
    expect(await page.text()).toBe('<html>x</html>')
    expect(String(fake.sent.at(-1)?.params.expression)).toContain('innerText.slice(0, 1000000)')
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
