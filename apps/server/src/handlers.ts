import type {
  SettingsPatch,
  AnswerBody,
  CreateProjectBody,
  CreateSkillBody,
  PermissionRequestBody,
  RenameProjectBody,
  RouteName,
  Settings,
  StartTurnBody,
} from '@sirus/app-api'
import type { PermissionMode } from '@sirus/contracts'
import type { AnswerPayload, SirusCore, StartTurnOptions } from '@sirus/runtime'
import type { SecretStore } from '@sirus/platform'
import { mergeSettings } from './settings-patch.js'
import { TEST_BUDGET_MS, type OrchestratorService } from './orchestrator-service.js'
import type { PullService } from './pull-service.js'
import type { SetupService } from '@sirus/setup'
import { HttpError } from './errors.js'
import {
  toApiHealth,
  toApiModels,
  toApiProject,
  toApiProjects,
  toApiSession,
  toApiSkill,
} from './mappers.js'
import type { BrainService } from './brain-service.js'
import type { BrowserService } from './browser-service.js'
import type { SearchToolsService } from './search-tools-service.js'
import { createBrainHandlers } from './brain-handlers.js'
import { createSearchKeysHandlers } from './search-keys-handlers.js'
import { createSetupHandlers } from './setup-handlers.js'
import type { SettingsStore } from './settings-store.js'

export interface RouteInput {
  readonly params: Readonly<Record<string, string>>
  readonly query: unknown
  readonly body: unknown
}

export type Handler = (input: RouteInput) => Promise<unknown>

export interface HandlerDeps {
  readonly core: SirusCore
  readonly settingsStore: SettingsStore
  readonly version: string
  /** First-run setup (also what `sirus setup` runs). */
  readonly setup: SetupService
  /** The read-only brain viewer. */
  readonly brain: BrainService
  /** SIRUS's own browser: status, download and removal. */
  readonly browser: BrowserService
  /** The model download: one at a time, with progress. */
  readonly pull: PullService
  /** The orchestrator's decision model: status and a sample decision. */
  readonly orchestrator: OrchestratorService
  /** The optional local search tools: status, download and removal. */
  readonly searchTools: SearchToolsService
  /** Where the user's search keys are kept (the OS keychain). */
  readonly secrets: SecretStore
}

const param = (input: RouteInput, name: string): string => input.params[name] ?? ''

/**
 * What the core takes for a turn: only the fields the caller set, and the orchestrator checkbox
 * (the turn's own value, else the app's setting).
 */
export function toTurnOptions(
  body: StartTurnBody,
  orchestrator: boolean | undefined,
): StartTurnOptions {
  return {
    text: body.text,
    ...(orchestrator === undefined ? {} : { orchestrator }),
    ...(body.model === undefined ? {} : { model: body.model }),
    ...(body.numCtx === undefined ? {} : { numCtx: body.numCtx }),
    ...(body.callMode === undefined ? {} : { callMode: body.callMode }),
    ...(body.skill === undefined ? {} : { skill: body.skill }),
    ...(body.userSkill === undefined ? {} : { userSkill: body.userSkill }),
  }
}

/** The answer in the core's shape; empty text is no text. */
export function toAnswerPayload(body: AnswerBody): AnswerPayload {
  const text = body.text === undefined || body.text === '' ? undefined : body.text
  if (body.kind === 'question') {
    return {
      kind: 'question',
      askId: body.askId,
      ...(body.choice === undefined ? {} : { choice: body.choice }),
      ...(text === undefined ? {} : { text }),
    }
  }
  return {
    kind: 'approval',
    askId: body.askId,
    ...(body.decision === undefined ? {} : { decision: body.decision }),
    ...(body.itemIds === undefined ? {} : { itemIds: body.itemIds }),
    ...(text === undefined ? {} : { text }),
  }
}

async function answerTurn(core: SirusCore, turnId: string, body: AnswerBody): Promise<unknown> {
  const result = await core.answer(turnId, toAnswerPayload(body))
  if (result.accepted) return { accepted: true }
  if (result.reason === 'confirm') {
    // The core parked a yes/no reading; the stream carries no event for it, so say it here.
    throw new HttpError(409, 'confirmation_needed', result.confirmation.question.prompt)
  }
  const status = result.reason === 'unclear' ? 422 : 409
  throw new HttpError(status, `answer_${result.reason}`, result.message)
}

export function createHandlers(deps: HandlerDeps): Record<RouteName, Handler> {
  const { core, settingsStore, version } = deps
  return {
    ...createSetupHandlers(deps.setup),
    ...createBrainHandlers(deps.brain),
    ...createSearchKeysHandlers(deps.secrets),
    orchestrator: () => deps.orchestrator.info(),
    orchestratorTest: () => deps.orchestrator.test(AbortSignal.timeout(TEST_BUDGET_MS)),
    browser: () => deps.browser.info(),
    browserInstall: () => deps.browser.install(),
    browserRemove: () => deps.browser.remove(),
    searchTools: () => deps.searchTools.info(),
    searchToolsInstall: () => deps.searchTools.install(),
    searchToolsRemove: () => deps.searchTools.remove(),
    screenAccess: () => core.screenAccess(),
    screenAccessRequest: () => core.requestScreenAccess(),
    computerPermissions: () => core.computerPermissions(),
    computerPermissionRequest: (input) =>
      core.requestComputerPermission((input.body as PermissionRequestBody).kind),
    computerPermissionsReset: () => core.resetComputerPermissions(),
    health: async () => toApiHealth(await core.health(), version),
    models: async () => toApiModels(await core.models()),
    unloadModel: async (input) => {
      const { model, confirmed } = input.body as { model: string; confirmed?: boolean }
      await core.unloadModel(model, confirmed === true ? { confirmed } : undefined)
      return { unloaded: true, model }
    },
    systemMemory: () => core.memoryStatus(),
    loadModel: (input) => {
      const { model, numCtx } = input.body as { model: string; numCtx?: number }
      return core.loadModel(model, numCtx)
    },
    pullInfo: () => Promise.resolve(deps.pull.info()),
    cancelPull: () => Promise.resolve(deps.pull.cancel()),
    pullModel: (input) => Promise.resolve(deps.pull.start((input.body as { model: string }).model)),
    projects: async () => {
      const [projects, sessions] = await Promise.all([core.projects.list(), core.sessions.list()])
      return toApiProjects(projects, sessions)
    },
    createProject: async (input) =>
      toApiProject(await core.projects.create(input.body as CreateProjectBody), []),
    renameProject: async (input) => {
      const id = param(input, 'id')
      const renamed = await core.projects.rename(id, (input.body as RenameProjectBody).name)
      return toApiProject(renamed, await core.sessions.list(id))
    },
    removeProject: async (input) => {
      await core.projects.remove(param(input, 'id'))
      return { accepted: true }
    },
    sessions: async (input) => {
      const { project } = input.query as { project?: string }
      return (await core.sessions.list(project)).map(toApiSession)
    },
    createSession: async (input) =>
      toApiSession(
        await core.sessions.create(input.body as { title?: string; projectId?: string }),
      ),
    session: async (input) => {
      const detail = await core.sessions.get(param(input, 'id'))
      return { session: toApiSession(detail.session), events: detail.events }
    },
    patchSession: async (input) =>
      toApiSession(
        await core.sessions.update(
          param(input, 'id'),
          input.body as { title?: string; projectId?: string; mode?: PermissionMode },
        ),
      ),
    deleteSession: async (input) => {
      await core.sessions.delete(param(input, 'id'))
      return { accepted: true }
    },
    startTurn: async (input) => {
      const body = input.body as StartTurnBody
      const orchestrator = body.orchestrator ?? (await settingsStore.load()).orchestrator
      const started = await core.startTurn(param(input, 'id'), toTurnOptions(body, orchestrator))
      return { turnId: started.turnId }
    },
    answer: (input) => answerTurn(core, param(input, 'turnId'), input.body as AnswerBody),
    cancel: (input) => {
      core.cancel(param(input, 'turnId'))
      return Promise.resolve({ accepted: true })
    },
    steer: (input) => {
      core.steer(param(input, 'turnId'), (input.body as { text: string }).text)
      return Promise.resolve({ accepted: true })
    },
    skills: async (input) => {
      const { projectId } = input.query as { projectId?: string }
      const { globalDir, skills } = await core.skills.list(projectId)
      return { globalDir, skills: skills.map(toApiSkill) }
    },
    createSkill: async (input) =>
      toApiSkill(await core.skills.create(input.body as CreateSkillBody)),
    settings: () => settingsStore.load(),
    putSettings: (input) => settingsStore.save(input.body as Settings),
    patchSettings: async (input) =>
      settingsStore.save(mergeSettings(await settingsStore.load(), input.body as SettingsPatch)),
  }
}
