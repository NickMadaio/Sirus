import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createFakeBrowser, fakeProxy, scriptTargets, type FakeBrowser } from './fake-cdp.js'
import { installBrowser } from './installer.js'
import { readInstallRecordSync, type InstallRecord } from './install-record.js'
import { browserRoot } from './paths.js'
import { startBrowser, type RunningOptions } from './running-browser.js'
import { fakeInstallFetch } from './test-install.js'

let dataDir: string
let record: InstallRecord
beforeEach(async () => {
  dataDir = await mkdtemp(join(tmpdir(), 'sirus-running-'))
  await installBrowser({
    dataDir,
    platform: 'darwin',
    arch: 'arm64',
    fetch: fakeInstallFetch(),
    now: () => 1,
  })
  const read = readInstallRecordSync(dataDir)
  if (read === undefined) throw new Error('no install')
  record = read
})
afterEach(async () => {
  await rm(dataDir, { recursive: true, force: true })
})

function options(fake: FakeBrowser, over: Partial<RunningOptions> = {}) {
  const proxies: ReturnType<typeof fakeProxy>[] = []
  const launched: string[][] = []
  let exits = 0
  const opts: RunningOptions = {
    dataDir,
    record,
    launcher: (program, args) => {
      launched.push([program, ...args])
      return { transport: fake.transport, pid: 31, kill: () => undefined }
    },
    vetHost: () => Promise.resolve(undefined),
    startProxy: () => {
      const proxy = fakeProxy(5000 + proxies.length)
      proxies.push(proxy)
      return Promise.resolve(proxy)
    },
    sleep: () => Promise.resolve(),
    now: () => 0,
    onExit: () => {
      exits += 1
    },
    ...over,
  }
  return { opts, proxies, launched, exits: () => exits }
}

describe('startBrowser', () => {
  it('cleans up after a browser that does not answer at start', async () => {
    const fake = createFakeBrowser()
    fake.handle('Browser.getVersion', () => {
      throw new Error('gone')
    })
    const { opts, proxies, exits } = options(fake)
    await expect(startBrowser(opts)).rejects.toThrow(/gone/)
    expect(proxies[0]?.closed()).toBe(1)
    expect(exits()).toBe(1)
    const left = await readdir(browserRoot(dataDir))
    expect(left.some((n) => n.startsWith('run-') || n === 'browser.pid')).toBe(false)
  })

  it('keeps a named profile only when asked, and ends cleanly when the browser closes', async () => {
    const fake = createFakeBrowser()
    scriptTargets(fake)
    const { opts, launched, exits } = options(fake, { persistentProfile: true })
    const browser = await startBrowser(opts)
    expect(launched[0]).toContain(
      `--user-data-dir=${join(browserRoot(dataDir), 'persistent-profile')}`,
    )
    fake.closeFromBrowser()
    await new Promise((resolve) => setTimeout(resolve, 5))
    expect(exits()).toBe(1)
    await browser.stop()
    expect(exits()).toBe(1)
    expect(await readdir(browserRoot(dataDir))).toContain('persistent-profile')
  })

  it('disposes of a context whose page never appears', async () => {
    const fake = createFakeBrowser()
    scriptTargets(fake)
    fake.handle('Target.createTarget', () => {
      throw new Error('no page')
    })
    const { opts, proxies } = options(fake)
    const browser = await startBrowser(opts)
    await expect(browser.openPage()).rejects.toThrow(/no page/)
    expect(fake.sent.filter((c) => c.method === 'Target.disposeBrowserContext')).toHaveLength(1)
    expect(proxies[1]?.closed()).toBe(1)
    await browser.stop()
  })
})
