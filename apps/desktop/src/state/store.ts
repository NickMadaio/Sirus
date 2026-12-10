import { computed, signal, type ReadonlySignal, type Signal } from '@preact/signals'
import {
  AppApiError,
  type AnswerBody,
  type AppClient,
  type BrowserInfo,
  type ModelSummary,
  type CreateProjectBody,
  type ProjectSummary,
  type SearchToolsInfo,
  type SessionSummary,
  type Settings,
  type SettingsPatch,
  type SetupStatus,
  type StartTurnBody,
  type StreamStatus,
  type TurnEnvelope,
} from '@sirus/app-api'
import type { PermissionMode, TurnEvent, TurnEventOf } from '@sirus/contracts'
import { frameScheduler, mergeDeltas, type Scheduler } from './frame-batch.js'
import { needsYou } from './selectors.js'
import { createModeState } from './mode-state.js'
import { createModelState, type ModelState } from './model-state.js'
import type { UnloadResult } from './unload-result.js'
import { deleteWhenStopped } from './delete-session.js'
import { applyToThread, replayThread, type Thread } from './thread.js'
import {
  dropProject,
  orderProjects,
  projectErrorMessage,
  rehomeSessions,
  upsertProject,
  type ProjectResult,
} from './projects.js'

export type Threads = ReadonlyMap<string, Thread>

export interface Store extends Pick<ModelState, 'memory' | 'pull'> {
  readonly client: AppClient
  readonly projects: Signal<readonly ProjectSummary[]>
  readonly sessions: Signal<readonly SessionSummary[]>
  readonly models: Signal<readonly ModelSummary[]>
  readonly settings: Signal<Settings | null>
  /** First-run progress; null until the core has answered (or if it cannot say). */
  readonly setup: Signal<SetupStatus | null>
  /** SIRUS's own browser, as the core last said; null until asked. */
  readonly browser: Signal<BrowserInfo | null>
  /** The local search tools, as the core last said; null until asked. */
  readonly searchTools: Signal<SearchToolsInfo | null>
  readonly threads: Signal<Threads>
  readonly selectedId: Signal<string | null>
  /** The project a not-yet-created chat will land in; null for the default. */
  readonly draftProjectId: Signal<string | null>
  /** The permission mode picked for a chat that is not created yet; null for the default. */
  readonly draftMode: Signal<PermissionMode | null>
  readonly connection: Signal<StreamStatus>
  readonly error: Signal<string | null>
  /** Projects with live counts derived from the session list. */
  readonly projectRows: ReadonlySignal<readonly ProjectSummary[]>
  readonly needsYouSessions: ReadonlySignal<readonly SessionSummary[]>
  refresh(): Promise<void>
  openSession(id: string): Promise<void>
  /** Clear the selection into a blank draft. Nothing is created until the first send. */
  startDraft(projectId?: string): void
  /** Creates a chat. Calls made while one is being created share that creation. */
  newSession(projectId?: string): Promise<SessionSummary | null>
  /** Resolves true when the turn started; false (with `error` set) when it did not. */
  send(sessionId: string, body: StartTurnBody): Promise<boolean>
  answer(turnId: string, body: AnswerBody): Promise<void>
  cancel(turnId: string): Promise<void>
  moveSession(id: string, projectId: string): Promise<void>
  /** The permission mode the open chat (or the draft) runs in. */
  currentMode(): PermissionMode
  /** Change how much the open chat asks first; for a draft, it applies once the chat is created. */
  setMode(mode: PermissionMode): Promise<void>
  /** After a plan: leave plan mode and tell SIRUS to go ahead. Resolves true when the turn started. */
  startPlan(sessionId: string): Promise<boolean>
  /** Make or adopt a project folder. Failures come back as a message, not in `error`. */
  createProject(body: CreateProjectBody): Promise<ProjectResult>
  renameProject(id: string, name: string): Promise<ProjectResult>
  /** Removes the record only; its chats move to General. */
  removeProject(id: string): Promise<ProjectResult>
  /**
   * Move a chat to SIRUS's trash folder and drop it from the lists. A running chat is refused
   * unless `stop` is set, which cancels its turn first. Resolves true when it is gone; false (with
   * `error` set) when it is not.
   */
  deleteSession(id: string, options?: { readonly stop?: boolean }): Promise<boolean>
  /** Saves settings. Resolves null when saved, else a message to show next to the Save button. */
  saveSettings(next: Settings): Promise<string | null>
  /** Saves only these settings, on top of what the core has saved (never a screen's old copy). */
  patchSettings(patch: SettingsPatch): Promise<string | null>
  refreshSetup(): Promise<void>
  /** Ask the core where the browser and the search tools stand (after a save, or on opening Settings). */
  refreshWeb(): Promise<void>
  /** Memory and the model list again (after a load, an unload or a download). */
  refreshMemory(): Promise<void>
  /** Load a model that fits. Resolves null when loaded, else why not. */
  loadModel(model: string, numCtx?: number): Promise<string | null>
  /** Unload a model SIRUS itself loaded. Resolves null when done, else why not. */
  unloadModel(model: string, confirmed?: boolean): Promise<UnloadResult>
  /** Download a model, on the user's click. Resolves null when started, else why not. */
  pullModel(name: string): Promise<string | null>
  connect(): () => void
}

function messageOf(error: unknown): string {
  if (error instanceof AppApiError) return error.message
  return error instanceof Error ? error.message : 'Something went wrong'
}

/** What to tell someone whose settings could not be saved. */
export function saveErrorMessage(error: unknown): string {
  if (error instanceof AppApiError && error.status === 409) {
    return 'A reply is still running. Wait for it to finish, or stop it, then save again.'
  }
  return messageOf(error)
}

/** Newest first. */
function byRecent(a: SessionSummary, b: SessionSummary): number {
  return Date.parse(b.updatedAt) - Date.parse(a.updatedAt)
}

export function upsertSession(
  list: readonly SessionSummary[],
  next: SessionSummary,
): readonly SessionSummary[] {
  const exists = list.some((session) => session.id === next.id)
  const merged = exists ? list.map((s) => (s.id === next.id ? next : s)) : [...list, next]
  return [...merged].sort(byRecent)
}

export function deriveProjects(
  projects: readonly ProjectSummary[],
  sessions: readonly SessionSummary[],
): readonly ProjectSummary[] {
  return projects.map((project) => {
    const mine = sessions.filter((session) => session.projectId === project.id)
    return {
      ...project,
      sessionCount: mine.length,
      needsYou: mine.filter((session) => needsYou(session.state)).length,
    }
  })
}

export interface StoreOptions {
  /** When a burst of streamed words is drawn; default the next animation frame. */
  readonly schedule?: Scheduler
  /** Pause between tries while a stopped chat winds down; default a real timer. */
  readonly wait?: (ms: number) => Promise<void>
}

export function createStore(client: AppClient, options: StoreOptions = {}): Store {
  const schedule = options.schedule ?? frameScheduler
  const projects = signal<readonly ProjectSummary[]>([])
  const sessions = signal<readonly SessionSummary[]>([])
  const models = signal<readonly ModelSummary[]>([])
  const settings = signal<Settings | null>(null)
  const setup = signal<SetupStatus | null>(null)
  const browser = signal<BrowserInfo | null>(null)
  const searchTools = signal<SearchToolsInfo | null>(null)
  const modelState = createModelState(client, models)
  const threads = signal<Threads>(new Map())
  const selectedId = signal<string | null>(null)
  const draftProjectId = signal<string | null>(null)
  const connection = signal<StreamStatus>('connecting')
  const error = signal<string | null>(null)
  /** Chats deleted here: a late update for one must not bring it back. */
  const deleted = new Set<string>()
  /** Live events that arrive while a session's history is still loading. */
  const loading = new Map<string, readonly TurnEvent[]>()

  const projectRows = computed(() => orderProjects(deriveProjects(projects.value, sessions.value)))
  const needsYouSessions = computed(() => sessions.value.filter((s) => needsYou(s.state)))

  const setThread = (sessionId: string, thread: Thread): void => {
    threads.value = new Map([...threads.value, [sessionId, thread]])
  }

  const guardOk = async (work: () => Promise<void>): Promise<boolean> => {
    try {
      await work()
      error.value = null
      return true
    } catch (caught) {
      error.value = messageOf(caught)
      return false
    }
  }
  const guard = async (work: () => Promise<void>): Promise<void> => {
    await guardOk(work)
  }

  const modes = createModeState({
    client,
    selectedId,
    sessions,
    settings,
    put: (session) => {
      sessions.value = upsertSession(sessions.value, session)
    },
    guard,
    send: (sessionId, body) => store.send(sessionId, body),
  })

  /** The chat being created right now, shared by every caller until it settles. */
  let creating: Promise<SessionSummary | null> | null = null
  /** Bumped by startDraft: a creation that began before it must not take the selection back. */
  let draftEpoch = 0

  /** Streamed words wait here, merged, until the next frame: one render per frame, not per piece. */
  let waiting: ReadonlyMap<string, TurnEventOf<'answer.delta'>> = new Map()
  let cancelFrame: (() => void) | undefined

  const apply = (sessionId: string, event: TurnEvent): void => {
    const thread = threads.value.get(sessionId)
    if (thread !== undefined) setThread(sessionId, applyToThread(thread, event))
  }

  const drawWaiting = (): void => {
    cancelFrame?.()
    cancelFrame = undefined
    const batch = waiting
    waiting = new Map()
    for (const [sessionId, delta] of batch) apply(sessionId, delta)
  }

  const holdDelta = (sessionId: string, delta: TurnEventOf<'answer.delta'>): void => {
    const earlier = waiting.get(sessionId)
    const next = earlier === undefined ? delta : mergeDeltas(earlier, delta)
    waiting = new Map([...waiting, [sessionId, next]])
    cancelFrame ??= schedule(drawWaiting)
  }

  const onTurn = ({ sessionId, event }: TurnEnvelope): void => {
    const buffered = loading.get(sessionId)
    if (buffered !== undefined) {
      loading.set(sessionId, [...buffered, event])
      return
    }
    // Words are held for the frame; anything else (a tool card, the final answer) goes after the
    // words that came before it. A delta of another turn never merges into a waiting one.
    const held = waiting.get(sessionId)
    if (
      event.type === 'answer.delta' &&
      event.parentId === undefined &&
      (held === undefined || held.turnId === event.turnId)
    ) {
      holdDelta(sessionId, event)
      return
    }
    drawWaiting()
    apply(sessionId, event)
  }

  const onSession = (session: SessionSummary): void => {
    if (deleted.has(session.id)) return
    sessions.value = upsertSession(sessions.value, session)
    if (!projects.value.some((project) => project.id === session.projectId)) {
      void client
        .projects()
        .then((next) => (projects.value = next))
        .catch(() => undefined)
    }
  }

  /** A chat is gone, deleted here or in another window: drop everything held for it. */
  const forget = (id: string): void => {
    deleted.add(id)
    sessions.value = sessions.value.filter((session) => session.id !== id)
    threads.value = new Map([...threads.value].filter(([key]) => key !== id))
    waiting = new Map([...waiting].filter(([key]) => key !== id))
    if (selectedId.value === id) store.startDraft()
    // Projects are made from their chats, so one left empty is gone from the core's list.
    void client
      .projects()
      .then((next) => (projects.value = next))
      .catch(() => undefined)
  }

  const projectChanged = (project: ProjectSummary): void => {
    projects.value = upsertProject(projects.value, project)
  }

  const projectGone = (id: string): void => {
    projects.value = dropProject(projects.value, id)
    sessions.value = rehomeSessions(sessions.value, id)
    if (draftProjectId.value === id) draftProjectId.value = null
  }

  const projectCall = async (
    work: () => Promise<ProjectSummary | undefined>,
  ): Promise<ProjectResult> => {
    try {
      const project = await work()
      return project === undefined ? { ok: true } : { ok: true, project }
    } catch (caught) {
      return { ok: false, message: projectErrorMessage(caught) }
    }
  }

  const store: Store = {
    client,
    projects,
    sessions,
    models,
    settings,
    setup,
    browser,
    searchTools,
    memory: modelState.memory,
    pull: modelState.pull,
    threads,
    selectedId,
    draftProjectId,
    draftMode: modes.draftMode,
    connection,
    error,
    projectRows,
    needsYouSessions,

    refresh: () =>
      guard(async () => {
        // Models come from the runtime (Ollama), which may be down. That must never hide the
        // chats and projects, which the core keeps on disk: load the rest, then report it.
        const [nextProjects, nextSessions, modelsResult, nextSettings, nextSetup] =
          await Promise.all([
            client.projects(),
            client.sessions(),
            client.models().then(
              (list) => ({ list, failure: null }),
              (caught: unknown) => ({ list: [], failure: caught }),
            ),
            client.settings(),
            // A core that cannot say leaves setup out of the way rather than blocking the app.
            client.setup.status().catch(() => null),
          ])
        setup.value = nextSetup
        projects.value = nextProjects
        sessions.value = [...nextSessions].sort(byRecent)
        models.value = modelsResult.list
        settings.value = nextSettings
        const { failure } = modelsResult
        if (failure !== null)
          throw failure instanceof Error ? failure : new Error('Could not list the models.')
      }),

    openSession: (id) =>
      guard(async () => {
        selectedId.value = id
        draftProjectId.value = null
        loading.set(id, [])
        try {
          const detail = await client.session(id)
          const live = loading.get(id) ?? []
          setThread(id, live.reduce(applyToThread, replayThread(detail.events)))
        } finally {
          loading.delete(id)
        }
      }),

    startDraft: (projectId) => {
      draftEpoch += 1
      selectedId.value = null
      draftProjectId.value = projectId ?? null
      modes.resetDraft()
    },

    currentMode: () => modes.current(),
    setMode: (mode) => modes.setMode(mode),
    startPlan: (sessionId) => modes.startPlan(sessionId),

    newSession: (projectId) => {
      if (creating !== null) return creating
      const epoch = draftEpoch
      const run = async (): Promise<SessionSummary | null> => {
        let created: SessionSummary | null = null
        await guard(async () => {
          const made = await client.createSession(projectId === undefined ? {} : { projectId })
          sessions.value = upsertSession(sessions.value, made)
          setThread(made.id, [])
          const pickedMode = epoch === draftEpoch ? modes.draftMode.value : null
          if (epoch === draftEpoch) {
            selectedId.value = made.id
            draftProjectId.value = null
          }
          // The mode picked in the draft must be on the chat before anything is sent to it: a
          // failure leaves the chat open but unsent, so a plan is never run in the wrong mode.
          created = pickedMode === null ? made : await modes.adoptDraft(made)
        })
        return created
      }
      const pending = run().finally(() => {
        creating = null
      })
      creating = pending
      return pending
    },

    send: (sessionId, body) =>
      guardOk(async () => {
        await client.startTurn(sessionId, body)
      }),

    answer: (turnId, body) =>
      guard(async () => {
        await client.answer(turnId, body)
      }),

    cancel: (turnId) =>
      guard(async () => {
        await client.cancel(turnId)
      }),

    moveSession: (id, projectId) =>
      guard(async () => {
        const moved = await client.patchSession(id, { projectId })
        sessions.value = upsertSession(sessions.value, moved)
      }),

    createProject: (body) =>
      projectCall(async () => {
        const made = await client.createProject(body)
        projectChanged(made)
        return made
      }),

    renameProject: (id, name) =>
      projectCall(async () => {
        const next = await client.renameProject(id, name)
        projectChanged(next)
        return next
      }),

    removeProject: (id) =>
      projectCall(async () => {
        await client.removeProject(id)
        projectGone(id)
        return undefined
      }),

    deleteSession: (id, deleteOptions = {}) =>
      guardOk(async () => {
        await deleteWhenStopped({
          client,
          id,
          stop: deleteOptions.stop === true,
          thread: threads.value.get(id),
          wait: options.wait,
        })
        forget(id)
      }),

    saveSettings: async (next) => {
      try {
        settings.value = await client.putSettings(next)
        // The browser's and the tools' "turned on" follows what was just saved.
        void store.refreshWeb()
        return null
      } catch (caught) {
        return saveErrorMessage(caught)
      }
    },

    patchSettings: async (patch) => {
      try {
        settings.value = await client.patchSettings(patch)
        void store.refreshWeb()
        return null
      } catch (caught) {
        return saveErrorMessage(caught)
      }
    },

    refreshMemory: () => modelState.refreshMemory(),
    loadModel: (model, numCtx) => modelState.loadModel(model, numCtx),
    unloadModel: (model, confirmed) => modelState.unloadModel(model, confirmed),
    pullModel: (name) => modelState.pullModel(name),

    refreshWeb: async () => {
      // A core that cannot say leaves what the app already knows.
      const ask = async <T>(call: () => Promise<T>, fallback: T): Promise<T> => {
        try {
          return await call()
        } catch {
          return fallback
        }
      }
      // A status event that arrives while we ask is newer than the answer, so it wins.
      const before = { browser: browser.value, searchTools: searchTools.value }
      const [nextBrowser, nextTools] = await Promise.all([
        ask(() => client.browser.info(), before.browser),
        ask(() => client.searchTools.info(), before.searchTools),
      ])
      if (browser.value === before.browser) browser.value = nextBrowser
      if (searchTools.value === before.searchTools) searchTools.value = nextTools
    },

    refreshSetup: async () => {
      setup.value = await client.setup.status().catch(() => setup.value)
    },

    connect: () => {
      let wasDown = false
      const close = client.stream(onTurn, onSession, {
        onSessionRemoved: forget,
        onProjectChanged: projectChanged,
        onProjectRemoved: projectGone,
        onBrowserStatus: (info) => {
          browser.value = info
        },
        onSearchToolsStatus: (info) => {
          searchTools.value = info
        },
        onPullStatus: (info) => {
          modelState.onPullStatus(info)
        },
        onStatus: (status) => {
          connection.value = status
          if (status === 'reconnecting') wasDown = true
          // Events may have been missed while the stream was down: reload from the saved state.
          if (status === 'open' && wasDown) {
            wasDown = false
            void store.refresh()
            if (selectedId.value !== null) void store.openSession(selectedId.value)
          }
        },
      })
      return () => {
        // Words still waiting for a frame are drawn, not lost, when the stream is closed.
        drawWaiting()
        close()
      }
    },
  }
  return store
}
