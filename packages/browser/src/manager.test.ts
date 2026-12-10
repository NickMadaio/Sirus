import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  axNode,
  createFakeBrowser,
  fakeProxy,
  scriptTargets,
  type FakeBrowser,
} from './fake-cdp.js'
import { installBrowser } from './installer.js'
import { createBrowserManager, type BrowserManager, type BrowserManagerDeps } from './manager.js'
import { browserRoot, pidFilePath, pinsPath } from './paths.js'
import { fakeInstallFetch, type Served } from './test-install.js'
import type { PageTiming } from './page.js'

const TIMING: PageTiming = {
  settleDelayMs: 0,
  pollMs: 10,
  quietMs: 20,
  navigationTimeoutMs: 200,
  actionTimeoutMs: 200,
}

function must<T>(value: T | undefined): T {
  if (value === undefined) throw new Error('expected a value')
  return value
}

let dataDir: string
beforeEach(async () => {
  dataDir = await mkdtemp(join(tmpdir(), 'sirus-manager-'))
})
afterEach(async () => {
  vi.useRealTimers()
  await rm(dataDir, { recursive: true, force: true })
})

interface Rig {
  readonly manager: BrowserManager
  readonly fakes: FakeBrowser[]
  readonly launches: string[][]
  readonly kills: () => number
  readonly created: string[]
  readonly proxies: ReturnType<typeof fakeProxy>[]
}

function rig(
  options: { consent?: boolean; served?: Served; overrides?: Partial<BrowserManagerDeps> } = {},
): Rig {
  const fakes: FakeBrowser[] = []
  const launches: string[][] = []
  const created: string[] = []
  const proxies: ReturnType<typeof fakeProxy>[] = []
  let killed = 0
  const manager = createBrowserManager({
    dataDir,
    platform: 'darwin',
    arch: 'arm64',
    fetch: fakeInstallFetch(options.served),
    now: () => Date.now(),
    consent: () => Promise.resolve(options.consent ?? true),
    vetHost: (host) => Promise.resolve(host === 'intranet.test' ? 'is private' : undefined),
    launcher: (executable, args) => {
      launches.push([executable, ...args])
      const fake = createFakeBrowser()
      const targets = scriptTargets(fake)
      fake.handle('Target.createTarget', (params) => {
        const targetId = `t${String(created.length + 1)}`
        created.push(targetId)
        targets.created.push(targetId)
        fake.emit('Target.attachedToTarget', {
          sessionId: `session-for-${targetId}`,
          targetInfo: { targetId, type: 'page', browserContextId: params.browserContextId },
          waitingForDebugger: true,
        })
        return { targetId }
      })
      fake.handle('Runtime.evaluate', (params) => ({
        result: {
          value:
            params.expression === 'document.title' ? 'T' : '<html><body>rendered</body></html>',
        },
      }))
      fake.handle('Accessibility.getFullAXTree', {
        nodes: [axNode('1', 'link', 'Go', { backendDOMNodeId: 5 })],
      })
      fakes.push(fake)
      return {
        transport: fake.transport,
        pid: 4242,
        kill: () => {
          killed += 1
        },
      }
    },
    proxy: () => {
      const proxy = fakeProxy(4100 + proxies.length)
      proxies.push(proxy)
      return Promise.resolve(proxy)
    },
    processTable: { commandOf: () => Promise.resolve(undefined), kill: () => undefined },
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, Math.min(ms, 2))),
    timing: TIMING,
    ...options.overrides,
  })
  return { manager, fakes, launches, kills: () => killed, created, proxies }
}

async function installed(): Promise<void> {
  await installBrowser({
    dataDir,
    platform: 'darwin',
    arch: 'arm64',
    fetch: fakeInstallFetch(),
    now: () => 1,
  })
}

describe('install', () => {
  it('starts missing, refuses without consent and downloads with it, announcing progress', async () => {
    const denied = rig({ consent: false })
    expect(denied.manager.status()).toBe('missing')
    await expect(denied.manager.beginInstall()).rejects.toThrow(/Settings › Web/)
    expect(denied.manager.status()).toBe('missing')

    const { manager } = rig()
    const seen: string[] = []
    manager.subscribe((state) => seen.push(state.status))
    const started = await manager.beginInstall()
    expect(started.status).toBe('downloading')
    expect((await manager.beginInstall()).status).toBe('downloading')
    await manager.settled()
    expect(manager.state()).toEqual({ status: 'ready', version: '131.0.1.2' })
    expect(seen).toContain('downloading')
    expect(seen.at(-1)).toBe('ready')
    expect((await manager.beginInstall()).status).toBe('ready')
  })

  it('reports a failed download and can try again', async () => {
    const { manager } = rig({ served: { zipStatus: 503 } })
    await manager.beginInstall()
    await manager.settled()
    expect(manager.state()).toEqual({
      status: 'error',
      error: 'The browser download failed (status 503).',
    })
    await expect(manager.interactivePage('turn')).rejects.toThrow(/isn't installed.*status 503/)
  })

  it('is ready at start when an earlier install is on disk', async () => {
    await installed()
    expect(rig().manager.state()).toEqual({ status: 'ready', version: '131.0.1.2' })
  })

  it('stops a download in progress when removed', async () => {
    const { manager } = rig()
    await manager.beginInstall()
    await manager.remove()
    expect(manager.status()).toBe('missing')
    await expect(readdir(browserRoot(dataDir))).rejects.toThrow()
  })

  it('names a non-error reason when an unexpected failure is not ours', async () => {
    const { manager } = rig({
      overrides: { fetch: () => Promise.reject(new Error('socket hang up')) },
    })
    await manager.beginInstall()
    await manager.settled()
    expect(manager.state()).toEqual({
      status: 'error',
      error: 'The browser could not be installed.',
    })
  })
})

describe('using the browser', () => {
  it('refuses to start before the browser is installed, or while it downloads', async () => {
    const { manager, launches } = rig()
    await expect(manager.interactivePage('turn')).rejects.toThrow(
      "The browser isn't installed. Turn it on in Settings › Web.",
    )
    await manager.beginInstall()
    await expect(manager.render('https://a.test/')).rejects.toThrow(/still downloading/)
    await manager.settled()
    expect(launches).toHaveLength(0)
  })

  it('starts lazily behind its proxy, with a throwaway profile, and gives each turn its own context', async () => {
    await installed()
    await mkdir(join(dataDir, 'browser/profile'), { recursive: true })
    const { manager, launches, created, fakes, proxies } = rig()
    expect(launches).toHaveLength(0)
    const page = await manager.interactivePage('turn-1')
    expect(await manager.interactivePage('turn-1')).toBe(page)
    expect(launches).toHaveLength(1)
    const args = launches[0] ?? []
    expect(args).toContain('--remote-debugging-pipe')
    expect(args).toContain('--proxy-server=http://127.0.0.1:4100')
    const profile = args.find((a) => a.startsWith('--user-data-dir=')) ?? ''
    expect(profile).toContain('/browser/run-')
    expect(await readdir(join(dataDir, 'browser'))).not.toContain('profile')
    expect(JSON.parse(await readFile(pidFilePath(dataDir), 'utf8'))).toMatchObject({ pid: 4242 })
    const fake = must(fakes[0])
    expect(fake.sent.find((c) => c.method === 'Target.createBrowserContext')?.params).toEqual({
      disposeOnDetach: true,
      proxyServer: 'http://127.0.0.1:4101',
      proxyBypassList: '<-loopback>',
    })
    expect(
      fake.sent.filter((c) => c.method === 'Browser.setPermission').map((c) => c.params),
    ).toContainEqual({
      permission: { name: 'local-network-access' },
      setting: 'denied',
      browserContextId: 'ctx-1',
    })
    const other = await manager.interactivePage('turn-2')
    expect(other).not.toBe(page)
    expect(created).toEqual(['t1', 't2'])
    expect(proxies).toHaveLength(3)
    await manager.endTurn('turn-1')
    expect(fake.sent.filter((c) => c.method === 'Target.disposeBrowserContext')).toHaveLength(1)
    expect(proxies[1]?.closed()).toBe(1)
    await manager.close()
    expect(await readdir(join(dataDir, 'browser'))).not.toContain('browser.pid')
    expect((await readdir(join(dataDir, 'browser'))).some((n) => n.startsWith('run-'))).toBe(false)
  })

  it('cleans up a browser a crash left behind before it launches', async () => {
    await installed()
    const program = join(browserRoot(dataDir), '131.0.1.2', 'x')
    await writeFile(
      pidFilePath(dataDir),
      JSON.stringify({ pid: 77, executable: program, owner: 999_999 }),
    )
    const killed: number[] = []
    const { manager } = rig({
      overrides: {
        processTable: {
          commandOf: (pid) => Promise.resolve(pid === 77 ? `${program} --headless` : undefined),
          kill: (pid) => {
            killed.push(pid)
          },
        },
      },
    })
    await manager.interactivePage('t')
    expect(killed).toEqual([77])
    await manager.close()
  })

  it('keeps the download pins when the browser is removed', async () => {
    await installed()
    const { manager } = rig()
    await manager.remove()
    expect(JSON.parse(await readFile(pinsPath(dataDir), 'utf8'))).toHaveProperty([
      '131.0.1.2/mac-arm64',
    ])
  })

  it('refuses a program that changed after the install', async () => {
    await installed()
    const { manager, launches } = rig()
    const record = (await import('./install-record.js')).readInstallRecordSync(dataDir)
    const { writeFile } = await import('node:fs/promises')
    await writeFile(
      join(dataDir, 'browser', record?.version ?? '', record?.executable ?? ''),
      'tampered',
    )
    await expect(manager.interactivePage('t')).rejects.toThrow(/changed since it was installed/)
    expect(launches).toHaveLength(0)
  })

  it('renders a page in a short-lived page and closes it', async () => {
    await installed()
    const { manager, fakes } = rig()
    expect(await manager.render('https://spa.test/')).toContain('rendered')
    const sent = fakes[0]?.sent ?? []
    expect(sent.filter((c) => c.method === 'Target.closeTarget')).toHaveLength(1)
    expect(sent.filter((c) => c.method === 'Target.createBrowserContext')).toHaveLength(1)
    expect(sent.filter((c) => c.method === 'Target.disposeBrowserContext')).toHaveLength(1)
    await manager.close()
  })

  it('fails a render whose navigation failed', async () => {
    await installed()
    const { manager, fakes } = rig()
    await manager.render('https://spa.test/')
    fakes[0]?.handle('Page.navigate', { errorText: 'net::ERR_FAILED' })
    await expect(manager.render('https://spa.test/')).rejects.toThrow(/Could not open/)
    await manager.close()
  })

  it('keeps at most three pages open', async () => {
    await installed()
    const { manager } = rig()
    await manager.interactivePage('t')
    const renders = [
      manager.render('https://a.test/'),
      manager.render('https://b.test/'),
      manager.render('https://c.test/'),
    ]
    const results = await Promise.allSettled(renders)
    expect(
      results.some(
        (r) => r.status === 'rejected' && String(r.reason).includes('Too many browser pages'),
      ),
    ).toBe(true)
    await manager.close()
  })

  it('answers questions about a turn page without starting the browser', async () => {
    await installed()
    const { manager, launches } = rig()
    expect(await manager.describe('t', 'e1')).toBeUndefined()
    expect(manager.currentUrl('t')).toBeUndefined()
    expect(manager.lastBlockedSend('t')).toBeUndefined()
    expect(launches).toHaveLength(0)
    const page = await manager.interactivePage('t')
    await page.snapshot()
    expect(manager.currentUrl('t')).toBe('about:blank')
    expect(manager.currentUrl('other')).toBeUndefined()
    expect(await manager.describe('t', 'e1')).toBeUndefined()
    expect(manager.lastBlockedSend('t')).toBeUndefined()
    manager.offer('t', 'c1', { method: 'POST', host: 'a.test' })
    expect(manager.takeOffer('t', 'c1')).toEqual({ method: 'POST', host: 'a.test' })
    await manager.close()
  })

  it('closes pages that pages open, with or without an opener, but not its own', async () => {
    await installed()
    const { manager, fakes } = rig()
    await manager.interactivePage('t')
    const fake = must(fakes[0])
    const attach = (sessionId: string, extra: Record<string, unknown>) => {
      fake.emit('Target.attachedToTarget', {
        sessionId,
        targetInfo: { targetId: sessionId, type: 'page', browserContextId: 'ctx-1', ...extra },
        waitingForDebugger: true,
      })
    }
    attach('popup', { openerId: 't1' })
    attach('noopener', {})
    await new Promise((resolve) => setTimeout(resolve, 5))
    const closed = fake.sent
      .filter((c) => c.method === 'Target.closeTarget')
      .map((c) => c.params.targetId)
    expect(closed).toEqual(['popup', 'noopener'])
    await manager.close()
  })

  it('starts again after the browser dies, and after a failed start', async () => {
    await installed()
    const { manager, fakes, launches } = rig()
    await manager.interactivePage('t')
    fakes[0]?.closeFromBrowser()
    await manager.interactivePage('t')
    expect(launches).toHaveLength(2)
    await manager.close()
  })
})

describe('when the browser is idle', () => {
  it('stops after the idle time, not while a call is running, and starts again on demand', async () => {
    await installed()
    const { manager, launches, kills } = rig({ overrides: { idleMs: 1_000 } })
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    await manager.interactivePage('t')
    await vi.advanceTimersByTimeAsync(999)
    expect(kills()).toBe(0)
    await vi.advanceTimersByTimeAsync(10)
    expect(kills()).toBe(1)
    await manager.interactivePage('t')
    expect(launches).toHaveLength(2)
    await manager.close()
    expect(kills()).toBe(2)
  })

  it('waits while a render is still running', async () => {
    await installed()
    const { manager, fakes, kills } = rig({ overrides: { idleMs: 50 } })
    await manager.interactivePage('t')
    fakes[0]?.handle('Page.navigate', async () => {
      await new Promise((resolve) => setTimeout(resolve, 120))
      return {}
    })
    const rendering = manager.render('https://slow.test/')
    await new Promise((resolve) => setTimeout(resolve, 80))
    expect(kills()).toBe(0)
    await rendering
    await manager.close()
  })
})
