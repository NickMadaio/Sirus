import type { z } from 'zod'
import { ErrorBodySchema } from './schemas.js'
import type {
  AnswerBody,
  CreateProjectBody,
  CreateSessionBody,
  CreateSkillBody,
  SkillInfo,
  SkillsResponse,
  PatchSessionBody,
  ProjectSummary,
  SessionSummary,
  Settings,
  SettingsPatch,
  StartTurnBody,
  TurnEnvelope,
} from './schemas.js'
import type { BrainNotesQuery } from './brain-schemas.js'
import type { BrowserInfo } from './browser-schemas.js'
import type { LoadModelBody, PullInfo } from './model-schemas.js'
import type { PermissionKind } from './screen-schemas.js'
import type { SearchKeyProvider } from './search-keys-schemas.js'
import type { SearchToolsInfo } from './search-tools-schemas.js'
import type {
  RuntimeChoice,
  SetupAccountsBody,
  SetupBrainBody,
  SetupProbeBody,
  SetupSearchBody,
  SetupStep,
} from './setup-schemas.js'
import { ROUTES, buildPath, type Route, type RouteName } from './routes.js'
import { openStream, type EventSourceCtor, type StreamStatus } from './stream.js'

/** A failed call: the server's error body, a network failure or a reply that broke the contract. */
export class AppApiError extends Error {
  readonly code: string
  readonly status: number

  constructor(code: string, message: string, status: number) {
    super(message)
    this.name = 'AppApiError'
    this.code = code
    this.status = status
  }
}

export interface AppClientOptions {
  readonly baseUrl: string
  readonly token: string
  readonly fetch?: typeof fetch
  readonly EventSourceImpl?: EventSourceCtor
}

export interface StreamHandlers {
  readonly onStatus?: (status: StreamStatus) => void
  readonly onSessionRemoved?: (sessionId: string) => void
  /** A project was made or renamed (here or in another window). */
  readonly onProjectChanged?: (project: ProjectSummary) => void
  /** A project was removed; its chats moved to General. */
  readonly onProjectRemoved?: (projectId: string) => void
  /** The browser download moved on: progress, ready, failed or removed. */
  readonly onBrowserStatus?: (info: BrowserInfo) => void
  /** The local search tools download moved on: progress, ready, failed or removed. */
  readonly onSearchToolsStatus?: (info: SearchToolsInfo) => void
  /** The model download moved on: progress, done or failed. */
  readonly onPullStatus?: (info: PullInfo) => void
}

type Out<Name extends RouteName> = z.output<(typeof ROUTES)[Name]['response']>

/** The first-run setup calls, grouped so the rest of the client stays small. */
export interface SetupClient {
  status(): Promise<Out<'setupStatus'>>
  completeStep(step: SetupStep): Promise<Out<'setupCompleteStep'>>
  finish(): Promise<Out<'setupFinish'>>
  models(): Promise<Out<'setupModels'>>
  useRuntime(runtime: RuntimeChoice): Promise<Out<'setupRuntime'>>
  probe(body?: SetupProbeBody): Promise<Out<'setupProbe'>>
  brain(scan?: boolean): Promise<Out<'setupBrain'>>
  applyBrain(body: SetupBrainBody): Promise<Out<'setupBrainApply'>>
  search(url?: string): Promise<Out<'setupSearch'>>
  applySearch(body: SetupSearchBody): Promise<Out<'setupSearchApply'>>
  accounts(): Promise<Out<'setupAccounts'>>
  applyAccounts(body: SetupAccountsBody): Promise<Out<'setupAccountsApply'>>
  permissions(): Promise<Out<'setupPermissions'>>
  checkPermissions(): Promise<Out<'setupPermissionsCheck'>>
}

/** The read-only brain viewer calls. */
export interface BrainClient {
  info(): Promise<Out<'brain'>>
  notes(query?: BrainNotesQuery): Promise<Out<'brainNotes'>>
  note(path: string): Promise<Out<'brainNote'>>
  backlinks(path: string): Promise<Out<'brainBacklinks'>>
}

/** SIRUS's own browser: where it stands, and the explicit download and removal. */
export interface BrowserClient {
  info(): Promise<Out<'browser'>>
  /** Start the download (returns at once; watch `onBrowserStatus`). Rejects with 409 while the setting is off. */
  install(): Promise<Out<'browserInstall'>>
  remove(): Promise<Out<'browserRemove'>>
}

/** The local search tools (uv, then ddgs): where they stand, and the explicit download and removal. */
export interface SearchToolsClient {
  info(): Promise<Out<'searchTools'>>
  /** Start the download (returns at once; watch `onSearchToolsStatus`). Nothing downloads any other way. */
  install(): Promise<Out<'searchToolsInstall'>>
  remove(): Promise<Out<'searchToolsRemove'>>
}

/** The user's own search keys in the OS keychain. Only whether a key is set ever comes back. */
export interface SearchKeysClient {
  list(): Promise<Out<'searchKeys'>>
  set(provider: SearchKeyProvider, key: string): Promise<Out<'putSearchKey'>>
  remove(provider: SearchKeyProvider): Promise<Out<'deleteSearchKey'>>
}

/** One method per endpoint; the UI codes against this, so a mock can stand in. */
export interface AppClient {
  health(): Promise<Out<'health'>>
  /** The decision model behind the orchestrator: which, installed or not, on or off. */
  orchestrator(): Promise<Out<'orchestrator'>>
  /** One sample decision (may load the model; only on the user's click). */
  testOrchestrator(): Promise<Out<'orchestratorTest'>>
  /** Whether Screen Recording is allowed for SIRUS's helper (a check; no dialog). */
  screenAccess(): Promise<Out<'screenAccess'>>
  /** Raises the macOS Screen Recording prompt (only for the moment screen viewing is turned on). */
  requestScreenAccess(): Promise<Out<'screenAccessRequest'>>
  /** Accessibility and Screen Recording as the helper sees them (a check; never a dialog). */
  computerPermissions(): Promise<Out<'computerPermissions'>>
  /** Raises the macOS dialog for one permission (what the Grant button does). */
  requestComputerPermission(kind: PermissionKind): Promise<Out<'computerPermissionRequest'>>
  /** Makes macOS forget SIRUS's grants so Grant starts clean (what "Reset and ask again" does). */
  resetComputerPermissions(): Promise<Out<'computerPermissionsReset'>>
  models(): Promise<Out<'models'>>
  unloadModel(model: string, confirmed?: boolean): Promise<Out<'unloadModel'>>
  /** Memory, the GPU budget, and every loaded model with who loaded it. */
  systemMemory(): Promise<Out<'systemMemory'>>
  /** Load an installed model if it fits. Rejects with 409 `wont_fit` when it would not. */
  loadModel(body: LoadModelBody): Promise<Out<'loadModel'>>
  /** Where the model download stands. */
  pullInfo(): Promise<Out<'pullInfo'>>
  /** Start a download (returns at once; watch `onPullStatus`). Only on the user's explicit click. */
  pullModel(model: string): Promise<Out<'pullModel'>>
  /** Stop the running download. */
  cancelPull(): Promise<Out<'cancelPull'>>
  projects(): Promise<Out<'projects'>>
  createProject(body: CreateProjectBody): Promise<ProjectSummary>
  renameProject(id: string, name: string): Promise<ProjectSummary>
  /** Forget a project (its chats move to General; its folder is untouched). */
  removeProject(id: string): Promise<void>
  sessions(project?: string): Promise<Out<'sessions'>>
  createSession(body?: CreateSessionBody): Promise<SessionSummary>
  session(id: string): Promise<Out<'session'>>
  patchSession(id: string, body: PatchSessionBody): Promise<SessionSummary>
  /** Move a chat to SIRUS's trash folder; rejects with 409 while a turn in it is running. */
  deleteSession(id: string): Promise<void>
  startTurn(sessionId: string, body: StartTurnBody): Promise<Out<'startTurn'>>
  answer(turnId: string, body: AnswerBody): Promise<Out<'answer'>>
  cancel(turnId: string): Promise<Out<'cancel'>>
  steer(turnId: string, text: string): Promise<Out<'steer'>>
  /** The user's skills (invalid ones carry `problems`); a project's too when its id is given. */
  skills(projectId?: string): Promise<SkillsResponse>
  /** Make a global skill from a template. Rejects with 409 when the name is taken. */
  createSkill(body: CreateSkillBody): Promise<SkillInfo>
  settings(): Promise<Settings>
  putSettings(settings: Settings): Promise<Settings>
  /** Save only these settings; the saved ones are the base, not a screen's copy of them. */
  patchSettings(patch: SettingsPatch): Promise<Settings>
  readonly setup: SetupClient
  readonly brain: BrainClient
  readonly browser: BrowserClient
  readonly searchTools: SearchToolsClient
  readonly searchKeys: SearchKeysClient
  stream(
    onEvent: (envelope: TurnEnvelope) => void,
    onSession: (session: SessionSummary) => void,
    handlers?: StreamHandlers,
  ): () => void
}

async function readError(response: Response): Promise<AppApiError> {
  const parsed = ErrorBodySchema.safeParse(await response.json().catch(() => undefined))
  if (parsed.success) {
    const { code, message } = parsed.data.error
    return new AppApiError(code, message, response.status)
  }
  return new AppApiError(
    'http_error',
    `Request failed with status ${String(response.status)}`,
    response.status,
  )
}

function resolveFetch(options: AppClientOptions): typeof fetch {
  const impl = options.fetch ?? globalThis.fetch
  return impl.bind(globalThis)
}

function resolveEventSource(options: AppClientOptions): EventSourceCtor {
  const ctor =
    options.EventSourceImpl ??
    (globalThis as unknown as { EventSource?: EventSourceCtor }).EventSource
  if (ctor === undefined) throw new AppApiError('unsupported', 'EventSource is not available', 0)
  return ctor
}

function queryString(route: Route, query: Readonly<Record<string, string | undefined>>): string {
  const checked = route.query?.parse(query) as Record<string, string | undefined> | undefined
  const entries = Object.entries(checked ?? {}).filter(
    (entry): entry is [string, string] => entry[1] !== undefined,
  )
  return entries.length === 0 ? '' : `?${new URLSearchParams(entries).toString()}`
}

export function createAppClient(options: AppClientOptions): AppClient {
  const doFetch = resolveFetch(options)

  async function call<Name extends RouteName>(
    name: Name,
    input: {
      readonly params?: Readonly<Record<string, string>>
      readonly query?: Readonly<Record<string, string | undefined>>
      readonly body?: unknown
    } = {},
  ): Promise<Out<Name>> {
    const route: Route = ROUTES[name]
    const body =
      route.body === undefined ? undefined : JSON.stringify(route.body.parse(input.body ?? {}))
    const url = `${options.baseUrl}${buildPath(route.path, input.params)}${queryString(route, input.query ?? {})}`
    let response: Response
    try {
      response = await doFetch(url, {
        method: route.method,
        headers: {
          Authorization: `Bearer ${options.token}`,
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        },
        ...(body === undefined ? {} : { body }),
      })
    } catch (cause) {
      const reason = cause instanceof Error ? cause.message : 'unknown error'
      throw new AppApiError('network', `Could not reach the SIRUS core: ${reason}`, 0)
    }
    if (!response.ok) throw await readError(response)
    const parsed = route.response.safeParse(await response.json().catch(() => undefined))
    if (!parsed.success) {
      throw new AppApiError(
        'invalid_response',
        `The core sent an unexpected reply to ${route.path}`,
        response.status,
      )
    }
    return parsed.data as Out<Name>
  }

  return {
    health: () => call('health'),
    orchestrator: () => call('orchestrator'),
    testOrchestrator: () => call('orchestratorTest'),
    screenAccess: () => call('screenAccess'),
    requestScreenAccess: () => call('screenAccessRequest'),
    computerPermissions: () => call('computerPermissions'),
    requestComputerPermission: (kind) => call('computerPermissionRequest', { body: { kind } }),
    resetComputerPermissions: () => call('computerPermissionsReset'),
    models: () => call('models'),
    unloadModel: (model, confirmed) =>
      call('unloadModel', { body: confirmed === true ? { model, confirmed } : { model } }),
    systemMemory: () => call('systemMemory'),
    loadModel: (body) => call('loadModel', { body }),
    pullInfo: () => call('pullInfo'),
    pullModel: (model) => call('pullModel', { body: { model } }),
    cancelPull: () => call('cancelPull'),
    projects: () => call('projects'),
    createProject: (body) => call('createProject', { body }),
    renameProject: (id, name) => call('renameProject', { params: { id }, body: { name } }),
    removeProject: async (id) => {
      await call('removeProject', { params: { id } })
    },
    sessions: (project) => call('sessions', { query: { project } }),
    createSession: (body = {}) => call('createSession', { body }),
    session: (id) => call('session', { params: { id } }),
    patchSession: (id, body) => call('patchSession', { params: { id }, body }),
    deleteSession: async (id) => {
      await call('deleteSession', { params: { id } })
    },
    startTurn: (id, body) => call('startTurn', { params: { id }, body }),
    answer: (turnId, body) => call('answer', { params: { turnId }, body }),
    cancel: (turnId) => call('cancel', { params: { turnId } }),
    steer: (turnId, text) => call('steer', { params: { turnId }, body: { text } }),
    skills: (projectId) => call('skills', { query: { projectId } }),
    createSkill: (body) => call('createSkill', { body }),
    settings: () => call('settings'),
    putSettings: (settings) => call('putSettings', { body: settings }),
    patchSettings: (patch) => call('patchSettings', { body: patch }),
    setup: {
      status: () => call('setupStatus'),
      completeStep: (step) => call('setupCompleteStep', { params: { step } }),
      finish: () => call('setupFinish'),
      models: () => call('setupModels'),
      useRuntime: (runtime) => call('setupRuntime', { body: { runtime } }),
      probe: (body = {}) => call('setupProbe', { body }),
      brain: (scan = false) => call('setupBrain', { query: { scan: scan ? '1' : '0' } }),
      applyBrain: (body) => call('setupBrainApply', { body }),
      search: (url) => call('setupSearch', { query: { url } }),
      applySearch: (body) => call('setupSearchApply', { body }),
      accounts: () => call('setupAccounts'),
      applyAccounts: (body) => call('setupAccountsApply', { body }),
      permissions: () => call('setupPermissions'),
      checkPermissions: () => call('setupPermissionsCheck'),
    },
    brain: {
      info: () => call('brain'),
      notes: (query = {}) =>
        call('brainNotes', {
          query: {
            q: query.q === '' ? undefined : query.q,
            limit: query.limit === undefined ? undefined : String(query.limit),
          },
        }),
      note: (path) => call('brainNote', { query: { path } }),
      backlinks: (path) => call('brainBacklinks', { query: { path } }),
    },
    browser: {
      info: () => call('browser'),
      install: () => call('browserInstall'),
      remove: () => call('browserRemove'),
    },
    searchTools: {
      info: () => call('searchTools'),
      install: () => call('searchToolsInstall'),
      remove: () => call('searchToolsRemove'),
    },
    searchKeys: {
      list: () => call('searchKeys'),
      set: (provider, key) => call('putSearchKey', { params: { provider }, body: { key } }),
      remove: (provider) => call('deleteSearchKey', { params: { provider } }),
    },
    stream: (onEvent, onSession, handlers = {}) =>
      openStream({
        baseUrl: options.baseUrl,
        token: options.token,
        EventSourceImpl: resolveEventSource(options),
        onEvent,
        onSession,
        onStatus: handlers.onStatus,
        onSessionRemoved: handlers.onSessionRemoved,
        onProjectChanged: handlers.onProjectChanged,
        onProjectRemoved: handlers.onProjectRemoved,
        onBrowserStatus: handlers.onBrowserStatus,
        onPullStatus: handlers.onPullStatus,
        onSearchToolsStatus: handlers.onSearchToolsStatus,
      }),
  }
}
