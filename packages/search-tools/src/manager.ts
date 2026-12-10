import { existsSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import { SirusError } from '@sirus/contracts'
import { installUv, type InstallDeps, type InstallProgress } from './installer.js'
import { toolsRoot, uvVersionDir } from './paths.js'
import { readInstallRecordSync } from './record.js'

export type SearchToolsStatus = 'missing' | 'downloading' | 'ready' | 'error'

/** What the app shows: where the tools stand and, while downloading, how far they are. */
export interface SearchToolsState {
  readonly status: SearchToolsStatus
  readonly version?: string
  readonly progress?: InstallProgress
  readonly error?: string
}

export type StateListener = (state: SearchToolsState) => void

export interface SearchToolsManager {
  state(): SearchToolsState
  subscribe(listener: StateListener): () => void
  /** Start the download. Returns at once with the new state; `settled` resolves when it ends. */
  beginInstall(): SearchToolsState
  settled(): Promise<void>
  /** Stop a download that is running (the server is shutting down). Installed tools stay. */
  close(): Promise<void>
  /** Stop a download and delete the tools folder (uv, its cache and its Pythons). */
  remove(): Promise<void>
}

export type ManagerDeps = Omit<InstallDeps, never>

function initialState(dataDir: string): SearchToolsState {
  const record = readInstallRecordSync(dataDir)
  const present =
    record !== undefined &&
    existsSync(join(uvVersionDir(dataDir, record.version), record.executable))
  return present ? { status: 'ready', version: record.version } : { status: 'missing' }
}

const reasonOf = (error: unknown): string =>
  error instanceof SirusError ? error.message : 'The local search tools could not be installed.'

export function createSearchToolsManager(deps: ManagerDeps): SearchToolsManager {
  let state = initialState(deps.dataDir)
  let listeners: readonly StateListener[] = []
  let installing: Promise<void> | undefined
  let abort: AbortController | undefined
  let lastProgressAt = 0

  const set = (next: SearchToolsState): void => {
    state = next
    for (const listener of listeners) listener(next)
  }

  const onProgress = (progress: InstallProgress): void => {
    const at = deps.now()
    if (at - lastProgressAt < 250 && state.progress?.phase === progress.phase) return
    lastProgressAt = at
    set({ status: 'downloading', progress })
  }

  async function run(controller: AbortController): Promise<void> {
    try {
      const record = await installUv(deps, { signal: controller.signal, onProgress })
      set({ status: 'ready', version: record.version })
    } catch (error) {
      set(
        controller.signal.aborted
          ? { status: 'missing' }
          : { status: 'error', error: reasonOf(error) },
      )
    } finally {
      installing = undefined
      abort = undefined
    }
  }

  return {
    state: () => state,
    subscribe(listener) {
      listeners = [...listeners, listener]
      return () => {
        listeners = listeners.filter((entry) => entry !== listener)
      }
    },
    beginInstall() {
      if (installing !== undefined || state.status === 'ready') return state
      const controller = new AbortController()
      abort = controller
      set({ status: 'downloading', progress: { phase: 'download', receivedBytes: 0 } })
      installing = run(controller)
      return state
    },
    settled: async () => {
      await installing
    },
    async close() {
      abort?.abort()
      await installing
    },
    async remove() {
      abort?.abort()
      await installing
      await rm(toolsRoot(deps.dataDir), { recursive: true, force: true })
      set({ status: 'missing' })
    },
  }
}
