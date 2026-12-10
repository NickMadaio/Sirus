import { existsSync } from 'node:fs'
import { join } from 'node:path'
import {
  SirusError,
  type Ask,
  type Clock,
  type PermissionMode,
  type ToolDefinition,
} from '@sirus/contracts'
import {
  DEFAULT_DENY_LIST,
  createAppBroker,
  createComputerTools,
  createGrantStore,
  createHelperClient,
  createLookAtScreenTool,
  createWindowTitleReader,
  spawnHelperTransport,
  type AppBroker,
  type ComputerDeps,
  type HelperClient,
  type TitledApp,
} from '@sirus/computer'
import type { ExecFn } from '@sirus/platform'
import type { ComputerAvailability } from './computer-availability.js'
import { GRANTS_FILE, createGrantsFile, moveAsideCorrupt } from './grants-file.js'
import { HELPER_MISSING_MESSAGE, discoverHelper } from './helper-discovery.js'
import {
  cachedTrust,
  checkHelperTrust,
  fileStamp,
  realTrustDeps,
  type Trust,
} from './helper-trust.js'
import { resetTccEntries } from './permission-reset.js'
import { createLazyHelper, type LazyHelper } from './lazy-helper.js'

/** The answer to "may SIRUS read the screen?". */
export interface ScreenAccessReport {
  readonly status: 'allowed' | 'not_granted' | 'unavailable'
  readonly detail?: string
}

/** The macOS permissions the page can look at and ask for. */
export type PermissionKind = 'accessibility' | 'screenRecording'

/** Where the two permissions stand, or why they cannot be looked at. */
export type ComputerPermissionsReport =
  | {
      readonly status: 'checked'
      readonly accessibility: boolean
      readonly screenRecording: boolean
    }
  | { readonly status: 'unavailable'; readonly reason: string }

/** What `permissions` is called with to raise the dialog for one permission. */
const PROMPT_FOR: Readonly<Record<PermissionKind, { accessibility: true } | { screen: true }>> = {
  accessibility: { accessibility: true },
  screenRecording: { screen: true },
}

/** What a turn takes from the computer package: tools wired to this core's helper and grants. */
export interface ComputerKit {
  readonly availability: ComputerAvailability
  /**
   * The computer tools for one turn. They ask through that turn's `ask`, so app cards and
   * sensitive-action cards reach the same surface as every other approval. Fails with
   * `unsupported` when the skill is off or this is not a Mac.
   */
  prepare(ask: Ask, options?: PrepareOptions): Promise<readonly ToolDefinition[]>
  /**
   * A notice about the saved app permissions (they could not be read and were set aside), once.
   * Only meaningful after `prepare`.
   */
  takeNotice(): string | undefined
  /** Whether `look_at_screen` can run: its own switch, separate from computer control. */
  readonly screenAvailability: ComputerAvailability
  /** `look_at_screen` when screen viewing is on, else nothing. No helper starts until it is used. */
  screenTools(): readonly ToolDefinition[]
  /**
   * The front window's title for `front_app`: present only when the helper may be used (computer
   * use or screen viewing is on), and it answers only for apps that are not on the deny list.
   */
  readonly windowTitle:
    ((app: TitledApp, signal?: AbortSignal) => Promise<string | undefined>) | undefined
  /**
   * Whether Screen Recording is allowed, asked of the helper without a dialog. Starts the helper
   * only when screen viewing or computer use is on; otherwise (or when it cannot be asked) it says
   * `unavailable` and why.
   */
  screenAccess(signal?: AbortSignal): Promise<ScreenAccessReport>
  /**
   * Like `screenAccess`, but asks macOS to show its Screen Recording prompt (when access is
   * missing and it has not been answered). Only for the moment the user turns screen viewing on.
   */
  requestScreenAccess(signal?: AbortSignal): Promise<ScreenAccessReport>
  /**
   * Where Accessibility and Screen Recording stand, asked of the helper without a dialog. It does
   * not depend on the computer-use or screen switches: looking is harmless, and the page that
   * turns those on needs to show what is missing first.
   */
  permissions(signal?: AbortSignal): Promise<ComputerPermissionsReport>
  /** Raises the macOS dialog for one permission, then reports where both stand. */
  requestPermission(kind: PermissionKind, signal?: AbortSignal): Promise<ComputerPermissionsReport>
  /**
   * Makes macOS forget SIRUS's Accessibility and Screen Recording entries (`tccutil reset`), then
   * reports where both stand. Only for the "Reset and ask again" button.
   */
  resetPermissions(signal?: AbortSignal): Promise<ComputerPermissionsReport>
  /** Stop the helper, if one was started. */
  close(): void
  /** Whether a helper process is up (for tests and status). */
  readonly helperRunning: boolean
}

/** What one turn changes about the computer tools. */
export interface PrepareOptions {
  /**
   * The chat's permission mode: how much the computer tools ask. `ask` asks about every send,
   * delete, submit, payment and settings change; the middle modes only about payments and
   * deleting; `auto` never asks about an app and only about payments. Absent: the strictest.
   */
  readonly permissionMode?: PermissionMode
  /** The chat the tools run for: an approval for an app lasts for this chat only. */
  readonly sessionId?: string
}

export interface ComputerKitOptions {
  readonly availability: ComputerAvailability
  /** Screen viewing. Default: off. */
  readonly screenAvailability?: ComputerAvailability
  readonly dataDir: string
  readonly helperPath: string | undefined
  readonly env: Readonly<Record<string, string | undefined>>
  readonly moduleDir: string
  readonly clock: Clock
  /** Replaces the real process spawn (tests). */
  readonly connect?: (path: string) => HelperClient
  readonly exists?: (path: string) => boolean
  /** How programs are run for the signature check (never the helper itself). */
  readonly exec: ExecFn
  readonly platform: NodeJS.Platform
  /** Replaces the safety check of the helper file (tests). */
  readonly trust?: (path: string) => Promise<Trust>
  readonly sleep?: (ms: number) => Promise<void>
}

const realSleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

const spawnClient = (path: string): HelperClient =>
  createHelperClient({ transport: spawnHelperTransport(path) })

/** Asks the helper about Screen Recording; `params` decides whether macOS may show its prompt. */
async function askScreenAccess(
  availability: ComputerAvailability,
  helper: () => HelperClient,
  params: { readonly screen?: boolean },
  signal: AbortSignal | undefined,
): Promise<ScreenAccessReport> {
  if (!availability.available) return { status: 'unavailable', detail: availability.reason }
  try {
    const access = await helper().call(
      'permissions',
      params,
      signal === undefined ? {} : { signal },
    )
    return { status: access.screenRecording ? 'allowed' : 'not_granted' }
  } catch (error) {
    return {
      status: 'unavailable',
      detail: error instanceof Error ? error.message : 'The SIRUS helper did not answer.',
    }
  }
}

/**
 * Asks a helper about both permissions. `params` decides whether macOS may show a dialog. Each
 * ask uses its own short-lived helper: macOS reads Screen Recording once per process, so a
 * long-lived helper keeps saying "not granted" after the user turns it on.
 */
async function askPermissions(
  platform: NodeJS.Platform,
  freshHelper: () => Promise<HelperClient>,
  params: { readonly accessibility?: true; readonly screen?: true },
  signal: AbortSignal | undefined,
): Promise<ComputerPermissionsReport> {
  if (platform !== 'darwin') {
    return { status: 'unavailable', reason: 'These permissions are only needed on macOS.' }
  }
  let client: HelperClient | undefined
  try {
    client = await freshHelper()
    const answer = await client.call('permissions', params, signal === undefined ? {} : { signal })
    return {
      status: 'checked',
      accessibility: answer.accessibility,
      screenRecording: answer.screenRecording,
    }
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'The SIRUS helper did not answer.'
    return { status: 'unavailable', reason }
  } finally {
    client?.close()
  }
}

/** What the computer tools ask, for a permission mode. */
function askingFor(mode: PermissionMode | undefined): Partial<ComputerDeps> {
  if (mode === undefined || mode === 'ask') return {}
  if (mode === 'auto') return { sensitiveAsks: 'payments', autoGrant: true }
  return { sensitiveAsks: 'critical' }
}

export function createComputerKit(options: ComputerKitOptions): ComputerKit {
  const { availability } = options
  const screenAvailability: ComputerAvailability = options.screenAvailability ?? {
    available: false,
    reason: 'Screen viewing is off.',
  }
  const helperUsable = availability.available || screenAvailability.available
  const exists = options.exists ?? existsSync
  let helper: LazyHelper | undefined
  let broker: Promise<AppBroker> | undefined
  let notice: string | undefined
  let checking: Promise<ComputerPermissionsReport> | undefined
  let resetting: Promise<ComputerPermissionsReport> | undefined

  // The signature check runs codesign, so a passing answer is kept while the file is unchanged.
  const vet =
    options.trust ??
    cachedTrust(
      (p) => checkHelperTrust(p, realTrustDeps(options.exec, options.platform)),
      fileStamp,
    )
  /** The helper's path, vetted; rejects with the reason when there is none. */
  const locateHelper = async (): Promise<string> => {
    const path = discoverHelper({
      explicit: options.helperPath,
      env: options.env,
      dataDir: options.dataDir,
      moduleDir: options.moduleDir,
      exists,
    })
    if (path === undefined) throw new SirusError('unsupported', HELPER_MISSING_MESSAGE)
    const trust = await vet(path)
    if (!trust.ok) {
      throw new SirusError(
        'policy_denied',
        `SIRUS did not start its helper because ${trust.reason}. Rebuild it with helpers/mac/scripts/bundle.sh.`,
      )
    }
    return path
  }
  const lazyHelper = (): LazyHelper => {
    helper ??= createLazyHelper({
      locate: locateHelper,
      connect: options.connect ?? spawnClient,
    })
    return helper
  }
  const freshHelper = async (): Promise<HelperClient> =>
    (options.connect ?? spawnClient)(await locateHelper())
  const appBroker = (): Promise<AppBroker> => {
    broker ??= loadBroker()
    return broker
  }
  async function loadBroker(): Promise<AppBroker> {
    const path = join(options.dataDir, GRANTS_FILE)
    const store = await createGrantStore({
      persistence: createGrantsFile(path),
      denyList: DEFAULT_DENY_LIST,
    })
    if (store.loadWarning !== undefined) {
      const kept = await moveAsideCorrupt(path, options.clock.now())
      notice = `${store.loadWarning} ${kept === undefined ? 'SIRUS will ask again for each app.' : 'The old file was kept beside it, and SIRUS will ask again for each app.'}`
    }
    return createAppBroker(store, DEFAULT_DENY_LIST)
  }

  const windowTitle = helperUsable
    ? createWindowTitleReader(lazyHelper(), DEFAULT_DENY_LIST)
    : undefined

  return {
    availability,
    screenAvailability,
    windowTitle,
    screenTools: () =>
      screenAvailability.available
        ? [createLookAtScreenTool({ helper: lazyHelper(), denyList: DEFAULT_DENY_LIST })]
        : [],
    screenAccess: (signal) => askScreenAccess(screenAvailability, lazyHelper, {}, signal),
    requestScreenAccess: (signal) =>
      askScreenAccess(screenAvailability, lazyHelper, { screen: true }, signal),
    permissions: (signal) => {
      // Polls from several triggers (focus, timer) share one helper start and one answer.
      checking ??= askPermissions(options.platform, freshHelper, {}, signal).finally(() => {
        checking = undefined
      })
      return checking
    },
    requestPermission: (kind, signal) =>
      askPermissions(options.platform, freshHelper, PROMPT_FOR[kind], signal),
    resetPermissions: (signal) => {
      if (options.platform !== 'darwin') {
        return Promise.resolve({
          status: 'unavailable',
          reason: 'These permissions are only needed on macOS.',
        })
      }
      resetting ??= (async () => {
        await resetTccEntries(options.exec, signal)
        // The long-lived helper (screen tools, window titles) read its permissions long ago;
        // the next call starts a new one that reads them again.
        await helper?.restart()
        return askPermissions(options.platform, freshHelper, {}, signal)
      })().finally(() => {
        resetting = undefined
      })
      return resetting
    },
    get helperRunning() {
      return helper?.running === true
    },
    takeNotice() {
      const text = notice
      notice = undefined
      return text
    },
    async prepare(ask, prepareOptions) {
      if (!availability.available) throw new SirusError('unsupported', availability.reason)
      return createComputerTools({
        helper: lazyHelper(),
        broker: await appBroker(),
        ask,
        clock: options.clock,
        sleep: options.sleep ?? realSleep,
        // Screenshots are not passed to models yet, so the tools read by OCR.
        hasVision: false,
        ...askingFor(prepareOptions?.permissionMode),
        ...(prepareOptions?.sessionId === undefined ? {} : { session: prepareOptions.sessionId }),
      })
    },
    close() {
      helper?.close()
    },
  }
}
