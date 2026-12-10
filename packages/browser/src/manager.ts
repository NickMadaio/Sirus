import { lookup as dnsLookup } from 'node:dns/promises'
import { existsSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import { SirusError } from '@sirus/contracts'
import type { FetchFn, LookupAll } from '@sirus/web'
import { readInstallRecordSync, type InstallRecord } from './install-record.js'
import { installBrowser, type InstallProgress } from './installer.js'
import { spawnLauncher, type Launcher } from './launcher.js'
import { cleanupLeftover, systemProcessTable, type ProcessTable } from './leftover.js'
import {
  CONSENT_MESSAGE,
  DOWNLOADING_MESSAGE,
  NOT_INSTALLED_MESSAGE,
  TOO_MANY_PAGES_MESSAGE,
} from './messages.js'
import {
  createStateHolder,
  type BrowserState,
  type BrowserStatus,
  type StateListener,
} from './manager-state.js'
import { browserRoot, versionDir } from './paths.js'
import type { BrowserPage, PageTiming } from './page.js'
import { startProxy } from './proxy.js'
import type { BlockedSend } from './request-guard.js'
import { startBrowser, type ProxyFactory, type RunningBrowser } from './running-browser.js'
import type { ElementInfo, SendScope } from './element-info.js'
import { createTurnPages } from './turn-pages.js'

export const DEFAULT_IDLE_MS = 5 * 60_000
export const DEFAULT_MAX_PAGES = 3
const PROGRESS_INTERVAL_MS = 250

export interface BrowserManagerDeps {
  readonly dataDir: string
  readonly platform: NodeJS.Platform
  readonly arch: string
  /** Fetches the download list and the archive (HTTPS to Google's hosts only). */
  readonly fetch: FetchFn
  readonly now: () => number
  /** True when the user turned the browser on in settings. Nothing downloads without it. */
  readonly consent: () => Promise<boolean>
  /** Why a host must not be reached from a page (private network), or undefined. */
  readonly vetHost: (hostname: string) => Promise<string | undefined>
  /** Resolves names for the browser's proxy (`dns.promises.lookup` by default). */
  readonly lookup?: LookupAll
  /** Starts the browser's proxies; tests pass a fake. */
  readonly proxy?: ProxyFactory
  /** The process list, to clean up a browser left by a crash; tests pass a fake. */
  readonly processTable?: ProcessTable
  /** The secrets SIRUS keeps (search keys); a page is never sent one of them. */
  readonly secretValues?: () => Promise<readonly (string | undefined)[]>
  /**
   * Keep the browser's profile between runs. Off by default and not offered in the app yet:
   * every turn still gets a fresh browsing context.
   */
  readonly persistentProfile?: boolean
  readonly launcher?: Launcher
  readonly sleep?: (ms: number) => Promise<void>
  readonly idleMs?: number
  readonly maxPages?: number
  readonly timing?: PageTiming
}

export interface BrowserManager {
  state(): BrowserState
  status(): BrowserStatus
  subscribe(listener: StateListener): () => void
  /**
   * Start the download if the user has turned the browser on. Returns at once with the new state;
   * `settled` resolves when the download has finished or failed. Throws `policy_denied` without consent.
   */
  beginInstall(): Promise<BrowserState>
  /** Resolves when no download is running. */
  settled(): Promise<void>
  /** Stop a download, close the browser and delete the browser folder (the download pins stay). */
  remove(): Promise<void>
  /**
   * The page a turn's browser tools work in, in a browsing context of the turn's own, starting
   * the browser if needed. Throws when it is not installed.
   */
  interactivePage(turnId: string): Promise<BrowserPage>
  /** The turn is over: close its page and context, and forget its approvals. */
  endTurn(turnId: string): Promise<void>
  /** The page's HTML after its scripts ran, from a throwaway context. Throws when it cannot. */
  render(url: string, signal?: AbortSignal): Promise<string>
  /** What a turn's page says about an element, for approvals. Never starts the browser. */
  describe(turnId: string, ref: string): Promise<ElementInfo | undefined>
  /** Where a turn's page is now, if it has one. */
  currentUrl(turnId: string): string | undefined
  /** The last send a turn's page refused, for the approval card of a retry. */
  lastBlockedSend(turnId: string): BlockedSend | undefined
  /** Record what an approval card offered for one call (see `takeOffer`). */
  offer(turnId: string, callId: string, scope: SendScope | undefined): void
  /** The send the user approved for this call, once. */
  takeOffer(turnId: string, callId: string): SendScope | undefined
  /** Stop the browser (it starts again on the next use). */
  close(): Promise<void>
}

const realSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms)
  })

function initialState(dataDir: string): BrowserState {
  const record = readInstallRecordSync(dataDir)
  const present =
    record !== undefined && existsSync(join(versionDir(dataDir, record.version), record.executable))
  return present ? { status: 'ready', version: record.version } : { status: 'missing' }
}

const reasonOf = (error: unknown): string =>
  error instanceof SirusError ? error.message : 'The browser could not be installed.'

export function createBrowserManager(deps: BrowserManagerDeps): BrowserManager {
  const holder = createStateHolder(initialState(deps.dataDir))
  const sleep = deps.sleep ?? realSleep
  const idleMs = deps.idleMs ?? DEFAULT_IDLE_MS
  const maxPages = deps.maxPages ?? DEFAULT_MAX_PAGES
  let installing: Promise<void> | undefined
  let installAbort: AbortController | undefined
  let running: Promise<RunningBrowser> | undefined
  const turns = createTurnPages({ idleMs })
  let pages: ReadonlySet<BrowserPage> = new Set()
  let busy = 0
  const table = deps.processTable ?? systemProcessTable(deps.platform)
  // A browser left running by a crash is cleaned up once, before the first launch.
  const leftover = cleanupLeftover(deps.dataDir, table).catch(() => false)
  const lookup: LookupAll = deps.lookup ?? ((host, opts) => dnsLookup(host, opts))
  const proxyFactory: ProxyFactory = deps.proxy ?? (() => startProxy({ lookup }))
  const isSecretText = async (text: string): Promise<boolean> => {
    const values = (await deps.secretValues?.().catch(() => [])) ?? []
    const typed = text.trim()
    return values.some((value) => value !== undefined && value.length >= 8 && value === typed)
  }
  /** Pages being opened right now; they count against the cap before they exist. */
  let opening = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  let lastProgressAt = 0

  const requireReady = (): InstallRecord => {
    const { status, error } = holder.get()
    if (status === 'downloading') throw new SirusError('unsupported', DOWNLOADING_MESSAGE)
    const record = status === 'ready' ? readInstallRecordSync(deps.dataDir) : undefined
    if (record === undefined) {
      const why = status === 'error' && error !== undefined ? ` (${error})` : ''
      throw new SirusError('unsupported', `${NOT_INSTALLED_MESSAGE}${why}`)
    }
    return record
  }

  async function stopBrowser(): Promise<void> {
    clearTimeout(timer)
    timer = undefined
    const current = running
    running = undefined
    turns.forget()
    pages = new Set()
    if (current !== undefined) await (await current.catch(() => undefined))?.stop()
  }

  const arm = (): void => {
    clearTimeout(timer)
    timer = setTimeout(() => {
      if (busy > 0) arm()
      else void stopBrowser()
    }, idleMs)
    timer.unref()
  }

  async function withBusy<T>(work: () => Promise<T>): Promise<T> {
    busy += 1
    arm()
    try {
      return await work()
    } finally {
      busy -= 1
      arm()
    }
  }

  function browser(): Promise<RunningBrowser> {
    const record = requireReady()
    running ??= leftover.then(() =>
      startBrowser({
        dataDir: deps.dataDir,
        record,
        launcher: deps.launcher ?? spawnLauncher,
        vetHost: deps.vetHost,
        startProxy: proxyFactory,
        sleep,
        now: deps.now,
        timing: deps.timing,
        isSecretText,
        persistentProfile: deps.persistentProfile,
        onExit: () => {
          running = undefined
          turns.forget()
          pages = new Set()
        },
      }),
    )
    running.catch(() => {
      running = undefined
    })
    return running
  }

  async function newPage(): Promise<BrowserPage> {
    if (pages.size + opening >= maxPages) {
      throw new SirusError('tool_failed', TOO_MANY_PAGES_MESSAGE)
    }
    opening += 1
    try {
      const page = await (await browser()).openPage()
      const close = page.close.bind(page)
      const tracked: BrowserPage = {
        ...page,
        async close() {
          pages = new Set([...pages].filter((entry) => entry !== tracked))
          await close()
        },
      }
      pages = new Set([...pages, tracked])
      return tracked
    } finally {
      opening -= 1
    }
  }

  function onProgress(progress: InstallProgress): void {
    const at = deps.now()
    const quiet = at - lastProgressAt < PROGRESS_INTERVAL_MS
    if (quiet && holder.get().progress?.phase === progress.phase) return
    lastProgressAt = at
    holder.set({ status: 'downloading', progress })
  }

  async function runInstall(controller: AbortController): Promise<void> {
    try {
      const record = await installBrowser(
        {
          dataDir: deps.dataDir,
          platform: deps.platform,
          arch: deps.arch,
          fetch: deps.fetch,
          now: deps.now,
        },
        { signal: controller.signal, onProgress },
      )
      holder.set({ status: 'ready', version: record.version })
    } catch (error) {
      holder.set(
        controller.signal.aborted
          ? { status: 'missing' }
          : { status: 'error', error: reasonOf(error) },
      )
    } finally {
      installing = undefined
      installAbort = undefined
    }
  }

  return {
    state: () => holder.get(),
    status: () => holder.get().status,
    subscribe: (listener) => holder.subscribe(listener),
    async beginInstall() {
      if (!(await deps.consent())) throw new SirusError('policy_denied', CONSENT_MESSAGE)
      if (installing !== undefined || holder.get().status === 'ready') return holder.get()
      const controller = new AbortController()
      installAbort = controller
      holder.set({ status: 'downloading', progress: { phase: 'manifest', receivedBytes: 0 } })
      installing = runInstall(controller)
      return holder.get()
    },
    settled: async () => {
      await installing
    },
    async remove() {
      installAbort?.abort()
      await installing
      await stopBrowser()
      await rm(browserRoot(deps.dataDir), { recursive: true, force: true })
      holder.set({ status: 'missing' })
    },
    interactivePage(turnId) {
      return withBusy(() => turns.get(turnId, newPage))
    },
    endTurn: (turnId) => turns.end(turnId),
    render(url, signal) {
      return withBusy(async () => {
        const page = await newPage()
        try {
          const result = await page.goto(url, [], signal)
          if (!result.ok) throw new SirusError('tool_failed', result.message)
          return await page.html()
        } finally {
          await page.close()
        }
      })
    },
    describe: async (turnId, ref) => turns.current(turnId)?.describe(ref),
    currentUrl: (turnId) => turns.current(turnId)?.url(),
    lastBlockedSend: (turnId) => turns.current(turnId)?.lastBlockedSend(),
    offer: (turnId, callId, scope) => {
      turns.offer(turnId, callId, scope)
    },
    takeOffer: (turnId, callId) => turns.takeOffer(turnId, callId),
    close: stopBrowser,
  }
}
