import {
  PullModelNameSchema,
  SirusError,
  parseContract,
  toIsoTimestamp,
  type AskRequest,
  type PullProgress,
  type SystemMemory,
} from '@sirus/contracts'
import { createOwnership, OWNERSHIP_POLL_MS, type Ownership } from '@sirus/models'
import type { UndoResult } from '@sirus/tools'
import { createActiveTurns } from './active-turns.js'
import type { AnswerResult } from './answers.js'
import { assemble, type Assembly, type SirusCoreDeps } from './assemble.js'
import { SirusCoreConfigSchema, type SirusCoreConfig, type SirusCoreConfigInput } from './config.js'
import { memoryStatus } from './memory-status.js'
import { createDecisionWarmup, type WarmState } from './decision-warmup.js'
import { createModelLoader, type LoadResult } from './model-loader.js'
import { summarizeModels, type ModelsReport } from './models-summary.js'
import type {
  ComputerPermissionsReport,
  PermissionKind,
  ScreenAccessReport,
} from './computer-kit.js'
import { createPendingAsks } from './pending-asks.js'
import { createCoreSkills, type SirusCoreSkills } from './user-skills/core-skills.js'
import { createCoreProjects, listProjectsWithCounts, requireProject } from './core-projects.js'
import {
  createProjectStore,
  type CreateProjectInput,
  type ProjectWithCount,
} from './project-store.js'
import { trackOwnership } from './owned-provider.js'
import { createRosterCache, forgetMissing } from './roster-cache.js'
import { appFolders, createInstalledApps } from './installed-apps.js'
import { decisionDeps, decisionWarmBackend } from './decision-wiring.js'
import { decisionLoadVia } from './decision-load.js'
import { createRouting } from './routing.js'
import { createSessionNotes } from './session-memory.js'
import {
  createSessionStore,
  SessionRecordSchema,
  type SessionPatch,
  type SessionStore,
} from './session-store.js'
import { beginTurn, type StartContext } from './turn-start.js'
import {
  StartTurnOptionsSchema,
  type CoreEvent,
  type Health,
  type SessionSummary,
  type StartTurnOptions,
  type StartedTurn,
} from './turn-types.js'

export interface SirusCoreSessions {
  create(input?: { title?: string; projectId?: string }): Promise<SessionSummary>
  /** Newest first. */
  list(projectId?: string): Promise<readonly SessionSummary[]>
  /** The session and every event of every turn, in order. */
  get(id: string): Promise<{
    session: SessionSummary
    events: Awaited<ReturnType<SessionStore['get']>>['events']
  }>
  update(id: string, patch: SessionPatch): Promise<SessionSummary>
  /**
   * Move a session to SIRUS's trash folder (`<dataDir>/trash/sessions/`); nothing is erased.
   * Refused (a `validation` error marked as a conflict) while a turn is running or waiting.
   */
  delete(id: string): Promise<void>
  listProjects(): Promise<readonly ProjectWithCount[]>
}

/** Projects: a folder each, with SIRUS's chats working inside it. */
export interface SirusCoreProjects {
  /** General first, then the rest; each with its folder and how many chats it holds. */
  list(): Promise<readonly ProjectWithCount[]>
  /** Make a folder (`mode: 'create'`) or adopt an existing one (`mode: 'select'`). */
  create(input: CreateProjectInput): Promise<ProjectWithCount>
  /** Change the name only. */
  rename(id: string, name: string): Promise<ProjectWithCount>
  /**
   * Forget a project; its chats move to General and its folder on disk is never touched. General
   * cannot be removed; refused (a conflict) while a chat in the project has a turn running.
   */
  remove(id: string): Promise<void>
}

/** The one API the CLI and the HTTP server share. */
export interface SirusCore {
  readonly sessions: SirusCoreSessions
  readonly projects: SirusCoreProjects
  /** The user's skills: list them, make a new one. */
  readonly skills: SirusCoreSkills
  /** Start a turn. Fails with `validation` if the session already has one running. */
  startTurn(sessionId: string, options: StartTurnOptions): Promise<StartedTurn>
  /**
   * Answer the card or question a turn is waiting on. Free text goes through the verdict parser;
   * a reading by a model comes back as `reason: 'confirm'` with a question to put to the user.
   */
  answer(turnId: string, payload: unknown): Promise<AnswerResult>
  /** The card or question a turn is waiting on, if any. */
  pendingAsk(turnId: string): AskRequest | undefined
  cancel(turnId: string): void
  /** Add a message the model sees at its next step. */
  steer(turnId: string, text: string): void
  /** Undo a turn's file changes; the most recent turn when none is named. */
  undo(turnId?: string): Promise<UndoResult>
  models(): Promise<ModelsReport>
  /**
   * Unload one model now. Refused (a `validation` error marked as a conflict) when it is not
   * loaded, when a turn is running, or when the runtime has nothing to unload. A model SIRUS did
   * not load is refused too, unless the user confirmed it (`confirmed: true`). Nothing in SIRUS
   * sets that flag by itself. It never touches any other model.
   */
  unloadModel(name: string, options?: UnloadOptions): Promise<void>
  /** Total and available memory, the GPU budget, and every loaded model with who loaded it. */
  memoryStatus(): Promise<SystemMemory>
  /**
   * Load one installed model now, if it fits (`WontFitError` otherwise, nothing loaded). A model
   * that is already loaded is left as it is. A model SIRUS loads becomes SIRUS's to unload.
   */
  loadModel(model: string, numCtx?: number): Promise<LoadResult>
  /** Whether the decision model is loaded and ready, loading, or why it is not. */
  decisionStatus(): WarmState
  /**
   * Load the decision model through the model loader (the fit check and the ownership claim, like
   * any model) and say how it went. Resolves when the load settles; a turn never calls it.
   */
  warmDecisionModel(): Promise<WarmState>
  /**
   * Download a model, yielding progress; the installed list is refreshed at the end. Call only
   * on an explicit user action. The name is checked (`name` or `name:tag`, never a URL or path).
   */
  pullModel(name: string, signal?: AbortSignal): AsyncIterable<PullProgress>
  health(): Promise<Health>
  /** Whether Screen Recording is allowed for the helper (a check; no dialog). */
  screenAccess(): Promise<ScreenAccessReport>
  /** Asks macOS to show its Screen Recording prompt; the answer is the status afterwards. */
  requestScreenAccess(): Promise<ScreenAccessReport>
  /** Accessibility and Screen Recording as the helper sees them (a check; no dialog). */
  computerPermissions(): Promise<ComputerPermissionsReport>
  /** Raises the macOS dialog for one permission; the answer is where both stand afterwards. */
  requestComputerPermission(kind: PermissionKind): Promise<ComputerPermissionsReport>
  /** Makes macOS forget SIRUS's Accessibility and Screen Recording entries; answers with the status afterwards. */
  resetComputerPermissions(): Promise<ComputerPermissionsReport>
  /** Hear every turn event and session change as it happens. Returns the unsubscribe. */
  subscribe(listener: (event: CoreEvent) => void): () => void
  /** Cancel running turns and flush the trace. */
  close(): Promise<void>
}

function toSummary(
  record: Awaited<ReturnType<SessionStore['read']>>,
  running: { readonly state: SessionSummary['state']; readonly turnId: string } | undefined,
): SessionSummary {
  const rest = {
    id: record.id,
    title: record.title,
    projectId: record.projectId,
    ...(record.mode === undefined ? {} : { mode: record.mode }),
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    turnIds: record.turnIds,
  }
  return running === undefined
    ? { ...rest, state: 'idle' }
    : { ...rest, state: running.state, activeTurnId: running.turnId }
}

/** Assemble the core from config. Nothing runs and no file is written until it is used. */
export function createSirusCore(input: SirusCoreConfigInput, deps: SirusCoreDeps = {}): SirusCore {
  const config: SirusCoreConfig = parseContract(SirusCoreConfigSchema, input, 'SIRUS config')
  const ownership = deps.ownership ?? createOwnership()
  const assembled = assemble(config, deps)
  const tracked = trackOwnership(assembled.provider, ownership, () => assembled.clock.now())
  const roster = createRosterCache(tracked, () => assembled.clock.now())
  const assembly = { ...assembled, provider: forgetMissing(tracked, roster) }
  const store = createSessionStore({
    dir: assembly.dirs.sessions,
    trashDir: assembly.dirs.trash,
    clock: assembly.clock,
    idGen: assembly.idGen,
  })
  const projectStore = createProjectStore({
    file: assembly.dirs.projects,
    generalFolder: config.generalFolder,
    env: {
      home: assembly.platform.env.HOME ?? assembly.platform.os.homeDir,
      dataDir: config.dataDir,
      platform: assembly.platform.os.platform,
    },
    clock: assembly.clock,
    idGen: assembly.idGen,
  })
  const active = createActiveTurns()
  const pending = createPendingAsks()
  let claimed: ReadonlySet<string> = new Set()
  /** Unloads in progress: a turn cannot start while the runtime is dropping a model. */
  let unloading = 0
  let listeners: readonly ((event: CoreEvent) => void)[] = []

  const emit = (event: CoreEvent): void => {
    for (const listener of listeners) {
      try {
        listener(event)
      } catch {
        // A subscriber's failure never stops a turn.
      }
    }
  }
  const summaryOf = async (id: string): Promise<SessionSummary> => {
    const turn = active.bySession(id)
    const running = turn === undefined ? undefined : { state: turn.state, turnId: turn.turnId }
    return toSummary(await store.read(id), running)
  }
  const loader = createModelLoader({
    provider: assembly.provider,
    ownership,
    roster,
    profiles: assembly.profiles,
    totalMemBytes: assembly.totalMemBytes,
    availableMemBytes: assembly.availableMemBytes,
    now: () => assembly.clock.now(),
    keepAliveSeconds: config.keepAliveSeconds,
  })
  const decisionModel = config.decision?.model
  const warmBackend = decisionWarmBackend(config, deps.fetch)
  const warmup =
    decisionModel === undefined || warmBackend === undefined
      ? undefined
      : createDecisionWarmup({
          model: decisionModel,
          loader,
          via: decisionLoadVia(warmBackend),
          presence: async () => {
            const found = (await roster.list()).find((info) => info.name === decisionModel)
            return found === undefined ? 'missing' : found.remote === true ? 'remote' : 'here'
          },
          now: () => assembly.clock.now(),
        })
  // Warmed once the core is up, not during a turn: a turn never waits on it.
  if (config.decision?.warm === true) void warmup?.start()
  const routing = createRouting({
    provider: assembly.provider,
    roster,
    profiles: assembly.profiles,
    clock: assembly.clock,
    keepAliveSeconds: config.keepAliveSeconds,
    roles: config.roles,
    policy: config.routerPolicy,
    decision: decisionDeps(config, deps.fetch),
    warmup,
    computerAvailable: assembly.kit.computer.availability.available,
    screenAvailable: assembly.kit.computer.screenAvailability.available,
    installedApps: createInstalledApps({
      folders: appFolders(assembly.platform.os.homeDir),
      now: () => assembly.clock.now(),
    }),
  })
  const emitSession = (id: string): void => {
    void summaryOf(id).then(
      (session) => {
        emit({ type: 'session', session })
      },
      () => undefined,
    )
  }

  const stopWatching = watchOwnership(assembly, ownership)
  const startContext: StartContext = {
    assembly,
    roster,
    config,
    deps,
    store,
    projects: projectStore,
    active,
    pending,
    routing,
    ownership,
    loader,
    notes: deps.brain === undefined ? undefined : createSessionNotes(deps.brain),
    publish: (sessionId, event) => {
      emit({ type: 'turn', sessionId, event })
    },
    emitSession,
  }

  const isBusy = (id: string): boolean => claimed.has(id) || active.bySession(id) !== undefined
  const claimChats = (ids: readonly string[]): (() => void) => {
    if (ids.some(isBusy)) {
      throw conflict('A chat in this project is still running. Stop it first, then remove it.')
    }
    claimed = new Set([...claimed, ...ids])
    return () => {
      claimed = new Set([...claimed].filter((id) => !ids.includes(id)))
    }
  }
  const projects = createCoreProjects({
    store,
    projects: projectStore,
    busy: isBusy,
    claim: claimChats,
    emit,
    emitSession,
  })
  const listedProject = async (projectId: string | undefined): Promise<void> => {
    if (projectId !== undefined) await requireProject(store, projectStore, projectId)
  }
  return {
    projects,
    skills: createCoreSkills({ store: assembly.skills, projects: projectStore }),
    sessions: {
      create: async (options) => {
        await listedProject(options?.projectId)
        return summaryOf((await store.create(options)).id)
      },
      list: async (projectId) =>
        Promise.all((await store.list(projectId)).map((record) => summaryOf(record.id))),
      get: async (id) => ({ session: await summaryOf(id), events: (await store.get(id)).events }),
      update: async (id, patch) => {
        await listedProject(patch.projectId)
        await store.update(id, patch)
        return summaryOf(id)
      },
      delete: async (rawId) => {
        const id = parseContract(SessionRecordSchema.shape.id, rawId, 'session id')
        if (claimed.has(id) || active.bySession(id) !== undefined) {
          throw conflict('This chat is still running. Stop it first, then delete it.')
        }
        claimed = new Set([...claimed, id])
        try {
          await store.remove(id)
        } finally {
          claimed = new Set([...claimed].filter((entry) => entry !== id))
        }
        emit({ type: 'session.removed', sessionId: id })
      },
      listProjects: () => listProjectsWithCounts(store, projectStore),
    },
    async startTurn(sessionId, rawOptions) {
      if (unloading > 0) throw conflict('A model is being unloaded. Try again in a moment.')
      if (claimed.has(sessionId) || active.bySession(sessionId) !== undefined) {
        throw new SirusError('validation', 'This session already has a turn running.', {
          details: { conflict: true },
        })
      }
      claimed = new Set([...claimed, sessionId])
      const release = (): void => {
        claimed = new Set([...claimed].filter((id) => id !== sessionId))
      }
      try {
        return await beginTurn(startContext, rawOptions, sessionId, release)
      } catch (error) {
        release()
        throw error
      }
    },
    answer: (turnId, payload) => pending.answer(turnId, payload, active.get(turnId)?.reader),
    pendingAsk: (turnId) => pending.pending(turnId),
    cancel(turnId) {
      const turn = active.get(turnId)
      if (turn === undefined) throw new SirusError('validation', `No running turn "${turnId}".`)
      turn.controller.abort()
    },
    steer(turnId, text) {
      if (active.get(turnId) === undefined) {
        throw new SirusError('validation', `No running turn "${turnId}".`)
      }
      const message = parseContract(StartTurnOptionsSchema.shape.text, text, 'steering text')
      active.enqueue(turnId, {
        type: 'message',
        turnId,
        ts: toIsoTimestamp(assembly.clock.now()),
        text: message,
      })
    },
    undo: (turnId) => assembly.checkpoints.undo(turnId),
    models: async () =>
      summarizeModels(assembly.provider, assembly.profiles, ownership, assembly.clock.now(), {
        totalMemBytes: assembly.totalMemBytes,
        availableBytes: await assembly.availableMemBytes(),
      }),
    unloadModel: async (name, options) => {
      // Held from the first look to the runtime's answer, so a turn cannot start on the model.
      unloading += 1
      try {
        await unloadModel({
          provider: assembly.provider,
          ownership,
          busy: () => claimed.size > 0 || active.count() > 0,
          name,
          confirmed: options?.confirmed === true,
          nowMs: assembly.clock.now(),
        })
      } finally {
        unloading -= 1
      }
    },
    memoryStatus: () =>
      memoryStatus({
        provider: assembly.provider,
        ownership,
        totalMemBytes: assembly.totalMemBytes,
        availableMemBytes: assembly.availableMemBytes,
        nowMs: assembly.clock.now(),
      }),
    loadModel: (model, numCtx) => loader.load(model, numCtx),
    decisionStatus: () => warmup?.state() ?? { kind: 'idle' },
    warmDecisionModel: () => warmup?.start() ?? Promise.resolve({ kind: 'idle' }),
    pullModel: (name, signal) =>
      pullInstalled(
        assembly.provider,
        roster,
        parseContract(PullModelNameSchema, name, 'model name'),
        signal,
      ),
    health: () => checkHealth(assembly, config),
    screenAccess: () => assembly.kit.computer.screenAccess(),
    requestScreenAccess: () => assembly.kit.computer.requestScreenAccess(),
    computerPermissions: () => assembly.kit.computer.permissions(),
    requestComputerPermission: (kind) => assembly.kit.computer.requestPermission(kind),
    resetComputerPermissions: () => assembly.kit.computer.resetPermissions(),
    subscribe(listener) {
      listeners = [...listeners, listener]
      return () => {
        listeners = listeners.filter((entry) => entry !== listener)
      }
    },
    async close() {
      stopWatching()
      for (const id of claimed) active.bySession(id)?.controller.abort()
      assembly.kit.computer.close()
      await assembly.browser.close().catch(() => undefined)
      assembly.memory.close()
      await assembly.trace.close().catch(() => undefined)
    },
  }
}

/** Keeps ownership honest between requests: a look at the runtime every `OWNERSHIP_POLL_MS`. */
function watchOwnership(assembly: Assembly, ownership: Ownership): () => void {
  const timer = setInterval(() => {
    if (!ownership.tracking() || assembly.provider.kind !== 'ollama') return
    void assembly.provider.loadedModels().then(
      (loaded) => {
        ownership.observe(loaded, assembly.clock.now())
      },
      () => undefined,
    )
  }, OWNERSHIP_POLL_MS)
  timer.unref()
  return () => {
    clearInterval(timer)
  }
}

async function* pullInstalled(
  provider: Assembly['provider'],
  roster: Pick<ReturnType<typeof createRosterCache>, 'refresh'>,
  name: string,
  signal: AbortSignal | undefined,
): AsyncGenerator<PullProgress> {
  if (provider.kind !== 'ollama' || provider.pullModel === undefined) {
    throw new SirusError('unsupported', 'This runtime has no model downloads. Add the model there.')
  }
  yield* provider.pullModel(name, signal)
  await roster.refresh().catch(() => undefined)
}

function conflict(message: string): SirusError {
  return new SirusError('validation', message, { details: { conflict: true } })
}

interface UnloadInput {
  readonly provider: Assembly['provider']
  readonly ownership: Ownership
  /** Asked after the runtime was read, so a turn that began meanwhile still counts. */
  readonly busy: () => boolean
  readonly name: string
  /** The user said yes to unloading a model another app loaded. */
  readonly confirmed: boolean
  readonly nowMs: number
}

/** The user's own words on an unload: only they can unlock another app's model. */
export interface UnloadOptions {
  readonly confirmed?: boolean
}

/** The checks, in order, before SIRUS asks the runtime to drop a model. */
async function unloadModel(input: UnloadInput): Promise<void> {
  const { provider, ownership, name } = input
  if (provider.kind !== 'ollama' || provider.unloadModel === undefined) {
    throw conflict('This runtime keeps nothing resident, so there is nothing to unload.')
  }
  const loaded = await provider.loadedModels()
  ownership.observe(loaded, input.nowMs)
  if (!loaded.some((model) => model.name === name)) throw conflict(`${name} is not loaded.`)
  if (!input.confirmed && !ownership.isOwned(name)) {
    throw new SirusError('validation', `Another app loaded ${name}. Confirm to unload it.`, {
      details: { conflict: true, needsConfirm: true },
    })
  }
  if (input.busy()) {
    throw conflict(`A chat is still running, so ${name} was left loaded.`)
  }
  await provider.unloadModel(name)
}

async function checkHealth(assembly: Assembly, config: SirusCoreConfig): Promise<Health> {
  const reachable = await assembly.provider.loadedModels().then(
    () => true,
    () => false,
  )
  const { kind, baseUrl } = config.runtime
  return { ok: reachable, runtime: { kind, baseUrl, reachable } }
}
