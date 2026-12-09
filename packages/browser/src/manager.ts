import { existsSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import { SirusError } from '@sirus/contracts'
import type { FetchFn } from '@sirus/web'
import { readInstallRecordSync, type InstallRecord } from './install-record.js'
import { installBrowser, type InstallProgress } from './installer.js'
import { spawnLauncher, type Launcher } from './launcher.js'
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
import { startBrowser, type RunningBrowser } from './running-browser.js'
import type { ElementInfo } from './element-info.js'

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
  /** Stop a download, close the browser and delete the browser folder (profile included). */
  remove(): Promise<void>
  /** The page the browser tools work in, starting the browser if needed. Throws when it is not installed. */
  interactivePage(): Promise<BrowserPage>
  /** The page's HTML after its scripts ran, from a short-lived page. Throws when it cannot. */
  render(url: string, signal?: AbortSignal): Promise<string>
  /** What the interactive page says about an element, for approvals. Never starts the browser. */
  describe(ref: string): Promise<ElementInfo | undefined>
  /** Where the interactive page is now, if there is one. */
  currentUrl(): string | undefined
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
  let interactive: Promise<BrowserPage> | undefined
  let interactiveNow: BrowserPage | undefined
  let pages: ReadonlySet<BrowserPage> = new Set()
  let busy = 0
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
    interactive = undefined
    interactiveNow = undefined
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
    running ??= startBrowser({
      dataDir: deps.dataDir,
      record,
      launcher: deps.launcher ?? spawnLauncher,
      vetHost: deps.vetHost,
      sleep,
      now: deps.now,
      timing: deps.timing,
      onExit: () => {
        running = undefined
        interactive = undefined
        interactiveNow = undefined
        pages = new Set()
      },
    })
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
      const page = await (await browser()).newPage()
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
    interactivePage() {
      return withBusy(async () => {
        const current = interactive
        if (current !== undefined) return current
        const created = newPage()
        interactive = created
        created.then(
          (page) => {
            if (interactive === created) interactiveNow = page
          },
          () => {
            if (interactive === created) interactive = undefined
          },
        )
        return created
      })
    },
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
    describe: async (ref) => interactiveNow?.describe(ref),
    currentUrl: () => interactiveNow?.url(),
    close: stopBrowser,
  }
}
