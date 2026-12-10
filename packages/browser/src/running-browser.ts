import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import { SirusError } from '@sirus/contracts'
import { createCdpClient, type CdpClient } from './cdp-client.js'
import { BrowserContextSchema } from './cdp-schemas.js'
import { hashFile, type InstallRecord } from './install-record.js'
import { chromeArgs, type LaunchedBrowser, type Launcher } from './launcher.js'
import { removePidFile, writePidFile } from './leftover.js'
import {
  RUN_PROFILE_PREFIX,
  browserRoot,
  legacyProfileDir,
  persistentProfileDir,
  versionDir,
} from './paths.js'
import { createPage, type BrowserPage, type PageTiming } from './page.js'
import type { NetworkProxy } from './proxy.js'
import { createRequestGuard } from './request-guard.js'
import { watchTargets, type TargetWatch } from './target-watch.js'

const VersionSchema = z.looseObject({ userAgent: z.string().optional() })
const CLAIM_TIMEOUT_MS = 10_000
/** Chrome's names for reaching the local network and the machine itself, old and new. */
const LOCAL_NETWORK_PERMISSIONS = ['local-network-access', 'local-network', 'loopback-network']

export type ProxyFactory = () => Promise<NetworkProxy>

export interface RunningBrowser {
  readonly client: CdpClient
  /**
   * A page in a browsing context of its own: its own cookies and storage (in memory only) and its
   * own proxy. Closing the page disposes of both.
   */
  openPage(): Promise<BrowserPage>
  /** Stop the browser and everything in it. */
  stop(): Promise<void>
}

export interface RunningOptions {
  readonly dataDir: string
  readonly record: InstallRecord
  readonly launcher: Launcher
  readonly vetHost: (hostname: string) => Promise<string | undefined>
  /** Starts a proxy: one for the browser, one for each context. */
  readonly startProxy: ProxyFactory
  readonly sleep: (ms: number) => Promise<void>
  readonly now: () => number
  readonly timing?: PageTiming | undefined
  readonly isSecretText?: ((text: string) => Promise<boolean>) | undefined
  /** Keep a profile between runs (off by default; nothing in the app turns it on yet). */
  readonly persistentProfile?: boolean | undefined
  /** Called once when the browser goes away, however it happens. */
  readonly onExit: () => void
}

/** Headless Chrome announces itself as "HeadlessChrome"; sites that serve it a lesser page get the plain name. */
const plainAgent = (agent: string | undefined): string | undefined =>
  agent?.replace('HeadlessChrome', 'Chrome')

async function checkedProgram(dataDir: string, record: InstallRecord): Promise<string> {
  const program = join(versionDir(dataDir, record.version), record.executable)
  const actual = await hashFile(program).catch(() => undefined)
  if (actual !== record.executableSha256) {
    throw new SirusError(
      'policy_denied',
      'The browser file is missing or has changed since it was installed. Remove it and install it again in Settings › Web.',
    )
  }
  return program
}

/** The profile folder for this launch: a fresh throwaway one unless a kept one was asked for. */
async function profileFor(options: RunningOptions): Promise<string> {
  // The persistent profile older versions kept is no longer used.
  await rm(legacyProfileDir(options.dataDir), { recursive: true, force: true })
  if (options.persistentProfile === true) {
    await mkdir(persistentProfileDir(options.dataDir), { recursive: true, mode: 0o700 })
    return persistentProfileDir(options.dataDir)
  }
  await mkdir(browserRoot(options.dataDir), { recursive: true })
  return mkdtemp(join(browserRoot(options.dataDir), RUN_PROFILE_PREFIX))
}

/** Ask the browser to refuse local-network access in a context; older versions do not know it. */
async function denyLocalNetwork(client: CdpClient, browserContextId?: string): Promise<void> {
  const where = browserContextId === undefined ? {} : { browserContextId }
  await Promise.all(
    LOCAL_NETWORK_PERMISSIONS.map((name) =>
      client
        .send('Browser.setPermission', { permission: { name }, setting: 'denied', ...where })
        .catch(() => undefined),
    ),
  )
}

function claimWithin<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new SirusError('tool_failed', 'The browser did not open a page in time.'))
    }, ms)
    timer.unref()
    promise.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (error: unknown) => {
        clearTimeout(timer)
        reject(error instanceof Error ? error : new Error(String(error)))
      },
    )
  })
}

interface ContextDeps {
  readonly client: CdpClient
  readonly watch: TargetWatch
  readonly userAgent: string | undefined
  readonly options: RunningOptions
}

/** A new browsing context with its own proxy, and the one page in it. */
async function openContextPage(deps: ContextDeps): Promise<BrowserPage> {
  const { client, watch, options } = deps
  const proxy = await options.startProxy()
  let contextId: string | undefined
  const dispose = async (): Promise<void> => {
    if (contextId !== undefined) {
      watch.unregister(contextId)
      await client
        .send('Target.disposeBrowserContext', { browserContextId: contextId })
        .catch(() => undefined)
    }
    await proxy.close()
  }
  try {
    const created = await client.sendParsed(BrowserContextSchema, 'Target.createBrowserContext', {
      disposeOnDetach: true,
      proxyServer: `http://127.0.0.1:${String(proxy.port)}`,
      proxyBypassList: '<-loopback>',
    })
    const id = created.browserContextId
    contextId = id
    await denyLocalNetwork(client, id)
    const guard = createRequestGuard({ vetHost: options.vetHost, now: options.now })
    let taken = false
    const claimed = new Promise<{ sessionId: string; targetId: string }>((resolve) => {
      watch.register(id, {
        guard,
        proxy,
        claim(sessionId, targetId) {
          if (taken) return false
          taken = true
          resolve({ sessionId, targetId })
          return true
        },
      })
    })
    await client.send('Target.createTarget', { url: 'about:blank', browserContextId: id })
    const { sessionId, targetId } = await claimWithin(claimed, CLAIM_TIMEOUT_MS)
    const page = await createPage({
      client,
      sessionId,
      targetId,
      guard,
      network: proxy,
      userAgent: deps.userAgent,
      sleep: options.sleep,
      now: options.now,
      timing: options.timing,
      isSecretText: options.isSecretText,
    })
    return {
      ...page,
      async close() {
        await page.close()
        await dispose()
      },
    }
  } catch (error) {
    await dispose()
    throw error
  }
}

/**
 * Check the installed program is the one that was downloaded, start it on a pipe behind SIRUS's
 * proxy, and watch every target it makes. A program that changed since the install is refused:
 * its hash is compared at every launch.
 */
export async function startBrowser(options: RunningOptions): Promise<RunningBrowser> {
  const { dataDir } = options
  const program = await checkedProgram(dataDir, options.record)
  const profile = await profileFor(options)
  const throwaway = options.persistentProfile !== true
  const browserProxy = await options.startProxy()
  const child: LaunchedBrowser = options.launcher(program, chromeArgs(profile, browserProxy.port))
  if (child.pid !== undefined) await writePidFile(dataDir, child.pid, program)
  const client = createCdpClient(child.transport)
  let pages: ReadonlySet<BrowserPage> = new Set()
  let cleanup: Promise<void> | undefined
  /** Runs once, however the browser goes: the proxy, the pid file and a throwaway profile go too. */
  const exit = (): Promise<void> => {
    if (cleanup !== undefined) return cleanup
    cleanup = Promise.all([
      browserProxy.close(),
      removePidFile(dataDir),
      throwaway ? rm(profile, { recursive: true, force: true }) : undefined,
    ]).then(
      () => undefined,
      () => undefined,
    )
    options.onExit()
    return cleanup
  }
  child.transport.onClose(() => {
    void exit()
  })
  const watch = watchTargets(client)
  try {
    const version = await client.sendParsed(VersionSchema, 'Browser.getVersion')
    const userAgent = plainAgent(version.userAgent)
    await denyLocalNetwork(client)
    await watch.start()
    return {
      client,
      async openPage() {
        const page = await openContextPage({ client, watch, userAgent, options })
        const tracked: BrowserPage = {
          ...page,
          async close() {
            pages = new Set([...pages].filter((p) => p !== tracked))
            await page.close()
          },
        }
        pages = new Set([...pages, tracked])
        return tracked
      },
      async stop() {
        await Promise.all([...pages].map((page) => page.close().catch(() => undefined)))
        watch.stop()
        await client.send('Browser.close', {}, { timeoutMs: 2_000 }).catch(() => undefined)
        client.close()
        child.kill()
        await exit()
      },
    }
  } catch (error) {
    watch.stop()
    client.close()
    child.kill()
    await exit()
    throw error
  }
}
