import type { UnloadResult } from '../../state/unload-result.js'
import type { OrchestratorApi } from './orchestrator.js'
import type { SuggestedApi } from './suggested.js'
import type { PermissionsApi } from '../../permissions/types.js'
import type {
  AppClient,
  ScreenAccess,
  BrowserInfo,
  CreateSkillBody,
  ModelSummary,
  Settings,
  SkillInfo,
  SearchToolsInfo,
  SkillsResponse,
  SystemMemory,
} from '@sirus/app-api'

/** What the Skills page needs from the core. */
export interface SkillsApi {
  /** The global skills; with a project id, that project's own skills too. */
  readonly list: (projectId?: string) => Promise<SkillsResponse>
  readonly create: (body: CreateSkillBody) => Promise<SkillInfo>
  /** The projects that may have skills of their own. */
  readonly projects: readonly { readonly id: string; readonly name: string }[]
}

/** What the Computer use page needs: whether the screen may be read. */
export interface ScreenApi {
  readonly access: () => Promise<ScreenAccess>
  /** Raises the macOS Screen Recording prompt. Only for the moment screen viewing is turned on. */
  readonly request?: () => Promise<ScreenAccess>
}

/** What the Permissions & access page needs: look at the macOS permissions, and ask for one. */
export type { PermissionsApi } from '../../permissions/types.js'

/** What the Web search page needs from the core: the download states, and the calls that change them. */
export interface WebApi {
  /** Null until the core has answered. */
  readonly browser: BrowserInfo | null
  readonly searchTools: SearchToolsInfo | null
  readonly client: Pick<AppClient, 'browser' | 'searchTools' | 'searchKeys'>
  /** Ask again where the downloads stand. */
  readonly refresh: () => Promise<void>
}

/** What the Models page needs: memory, what is loaded, and the calls that load or unload. */
export interface ModelsApi {
  /** Null until the core has answered. */
  readonly memory: SystemMemory | null
  /** Ask again for memory and the model list. */
  readonly refresh: () => Promise<void>
  /** Load a model that fits. Resolves null when loaded, else why not in plain words. */
  readonly load: (model: string) => Promise<string | null>
  /** Unload a model; `confirmed` is the user's yes for one another app loaded. Null when done, else why not. */
  readonly unload: (model: string, confirmed?: boolean) => Promise<UnloadResult>
}

/** What every settings page gets: the draft, how to change it, and what the app can do. */
export interface SectionProps {
  readonly draft: Settings
  readonly onChange: (next: Settings) => void
  readonly models: readonly ModelSummary[]
  /** Workspace folders as text, one per line. */
  readonly roots: string
  readonly onRoots: (text: string) => void
  /** Runs inside the desktop shell, so it can quit, notify and so on. */
  readonly inShell: boolean
  /** A companion app that owns the chat bar, or null. */
  readonly claimOwner: string | null
  readonly onRunSetup?: (() => void) | undefined
  readonly onOpenBrain?: (() => void) | undefined
  /** The user's skills, from the core. Absent where there is no core to ask. */
  readonly skillsApi?: SkillsApi | undefined
  /** The browser, search tools and keys. Absent where there is no core to ask. */
  readonly web?: WebApi | undefined
  /** The screen permission, from the core. Absent where there is no core to ask. */
  readonly screenApi?: ScreenApi | undefined
  /** The macOS permissions, from the core. Absent where there is no core to ask. */
  readonly permissionsApi?: PermissionsApi | undefined
  /** Memory and the loaded models. Absent where there is no core to ask. */
  readonly modelsApi?: ModelsApi | undefined
  /** The orchestrator's decision model. Absent where there is no core to ask. */
  readonly orchestratorApi?: OrchestratorApi | undefined
  /** The suggested models and their downloads. Absent where there is no core to ask. */
  readonly suggestedApi?: SuggestedApi | undefined
}
