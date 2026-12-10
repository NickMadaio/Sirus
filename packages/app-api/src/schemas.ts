import {
  CallModeSchema,
  LocalModelNameSchema,
  ModelCapabilitiesSchema,
  ModelTierSchema,
  PermissionModeSchema,
  TurnEventSchema,
  TurnStateSchema,
} from '@sirus/contracts'
import { z } from 'zod'
import { SetupRecordSchema } from './setup-schemas.js'

const Id = z.string().min(1).max(128)
const Count = z.number().int().nonnegative()

/** What a session is doing, as the sidebar shows it. `idle` means no turn yet. */
export const SessionStateSchema = z.union([TurnStateSchema, z.literal('idle')])
export type SessionState = z.infer<typeof SessionStateSchema>

/** The most names `skills.disabled` and `skills.trustedProjects` hold. */
export const MAX_SKILL_SETTING_ENTRIES = 500

export const SKILLS = ['auto', 'chat', 'research', 'code', 'computer'] as const
export const SkillSchema = z.enum(SKILLS)
export type Skill = z.infer<typeof SkillSchema>

// ── Errors ───────────────────────────────────────────────────────────

/** Every non-2xx answer carries this body. */
export const ErrorBodySchema = z.object({
  error: z.object({ code: z.string(), message: z.string() }),
})
export type ErrorBody = z.infer<typeof ErrorBodySchema>

export const AcceptedSchema = z.object({ accepted: z.literal(true) })
export type Accepted = z.infer<typeof AcceptedSchema>

// ── Resources ────────────────────────────────────────────────────────

export const HealthSchema = z.object({
  ok: z.boolean(),
  version: z.string(),
  runtime: z.object({
    kind: z.string(),
    url: z.string(),
    reachable: z.boolean(),
  }),
})
export type Health = z.infer<typeof HealthSchema>

export const ModelProfileSummarySchema = z.object({
  callMode: CallModeSchema,
  tier: ModelTierSchema,
  toolBudget: z.number().int().positive(),
})

export const ModelSummarySchema = z.object({
  name: z.string().min(1),
  sizeBytes: Count,
  family: z.string().min(1).optional(),
  capabilities: ModelCapabilitiesSchema,
  loaded: z.boolean(),
  /** SIRUS itself loaded this model, so it may offer to unload it. Never true for another app's. */
  ownedBySirus: z.boolean().default(false),
  contextLength: z.number().int().positive().optional(),
  /** Memory the loaded model holds, in bytes: what unloading it frees. */
  loadedBytes: Count.optional(),
  profile: ModelProfileSummarySchema.optional(),
  /** For a model that is not loaded: what loading it takes and whether it fits right now. */
  loadFit: z.object({ needsBytes: Count, fits: z.boolean() }).optional(),
})
export type ModelSummary = z.infer<typeof ModelSummarySchema>

export const UnloadModelBodySchema = z.object({ model: z.string().min(1).max(256) })
export type UnloadModelBody = z.infer<typeof UnloadModelBodySchema>

export const UnloadedSchema = z.object({ unloaded: z.literal(true), model: z.string() })
export type Unloaded = z.infer<typeof UnloadedSchema>

export const ProjectSummarySchema = z.object({
  id: Id,
  name: z.string().min(1),
  sessionCount: Count,
  /** How many of its chats are waiting on the user. */
  needsYou: Count,
  /** The absolute folder SIRUS works in for this project's chats. */
  folder: z.string().min(1),
  /** `general` is the one always-there project for broad requests; the rest are `folder`. */
  kind: z.enum(['general', 'folder']),
})
export type ProjectSummary = z.infer<typeof ProjectSummarySchema>

export const SessionSummarySchema = z.object({
  id: Id,
  title: z.string(),
  projectId: Id,
  /** This chat's permission mode; absent means the default from settings. */
  mode: PermissionModeSchema.optional(),
  updatedAt: z.iso.datetime(),
  state: SessionStateSchema,
  lastNote: z.string().optional(),
})
export type SessionSummary = z.infer<typeof SessionSummarySchema>

export const SessionDetailSchema = z.object({
  session: SessionSummarySchema,
  events: z.array(TurnEventSchema),
})
export type SessionDetail = z.infer<typeof SessionDetailSchema>

/** The router's model roles (kept in step with `@sirus/router`; the server checks both agree). */
export const MODEL_ROLES = ['small', 'standard', 'large', 'coder', 'vision'] as const
export const ModelRoleSchema = z.enum(MODEL_ROLES)
export type ModelRole = z.infer<typeof ModelRoleSchema>

export const SettingsSchema = z.object({
  runtime: z.object({
    kind: z.enum(['ollama', 'openai-compatible']),
    baseUrl: z.string(),
  }),
  defaultModel: z.string().optional(),
  /**
   * Orchestrator mode: a decision model picks the skill and model for each turn. Not set: on when
   * the decision model is installed.
   */
  orchestrator: z.boolean().optional(),
  /** The decision model, when the user wants one other than SIRUS's own pick. */
  decisionModel: LocalModelNameSchema.optional(),
  /**
   * The small model for the chat bar and routing, when the user wants one other than SIRUS's
   * built-in model. Used only when it is installed.
   */
  orchestratorModel: z.string().min(1).max(256).optional(),
  search: z.object({
    searxngUrl: z.string().optional(),
    /** Use the local search tools (uv and ddgs) once installed. */
    ddgs: z.boolean(),
    /** Use Tavily's keyless search; the query goes to Tavily's cloud. On unless false. */
    cloudKeyless: z.boolean().optional(),
    /** Let SIRUS's own browser read a results page as the last resort. On unless false. */
    browserFallback: z.boolean().optional(),
  }),
  /** Global shortcut. Default `Control+Option+Space`; Option+Space clashes with ChatGPT. */
  shortcut: z.string().min(1),
  brainPath: z.string().optional(),
  workspaceRoots: z.array(z.string()),
  /** Search X (Twitter) in social search. Off unless true. */
  socialX: z.boolean().optional(),
  /** Let SIRUS use apps on this Mac (macOS only; it asks per app). Off unless true. */
  computerUse: z.boolean().optional(),
  /** Let SIRUS read the front window as text when asked (macOS only; read-only). Off unless true. */
  screen: z.object({ enabled: z.boolean() }).optional(),
  /**
   * SIRUS's own headless browser (reads JavaScript-heavy pages, clicks through sites). Off unless
   * true. Turning it on downloads nothing by itself: the download starts from `POST /api/browser/install`.
   */
  browser: z.object({ enabled: z.boolean() }).optional(),
  /**
   * Skills the user switched off by name: left out of the prompt and refused by `use_skill`.
   * `trustedProjects` are the ids of projects whose own `.sirus/skills` may be used (none by default).
   */
  skills: z
    .object({
      disabled: z.array(z.string().min(1)).max(MAX_SKILL_SETTING_ENTRIES),
      trustedProjects: z.array(z.string().min(1)).max(MAX_SKILL_SETTING_ENTRIES).default([]),
    })
    .optional(),
  /** How much SIRUS asks first, for a chat that has not chosen its own mode. `smart` unless set. */
  permissions: z.object({ defaultMode: PermissionModeSchema }).optional(),
  /** Native notifications when a chat needs the user or ends. On unless false. */
  notifications: z.boolean().optional(),
  /** Put the chat's title in a notification. Off unless true: a title can be private. */
  notificationTitles: z.boolean().optional(),
  /**
   * What the desktop app does at quit with a model SIRUS itself loaded: ask (the default), always
   * unload it, or always keep it loaded. Models SIRUS did not load are never touched.
   */
  unloadOnQuit: z.enum(['ask', 'unload', 'keep']).optional(),
  /** Which roster model plays each router role. A role left out is picked automatically. */
  roles: z.partialRecord(ModelRoleSchema, z.string().min(1)).optional(),
  /** The user's changes to the router's policy table. A bad one is ignored with a notice. */
  routerPolicy: z.record(z.string(), z.unknown()).optional(),
  /** First-run setup progress. Never holds a secret. */
  setup: SetupRecordSchema.optional(),
})
export type Settings = z.infer<typeof SettingsSchema>

/** A change to some settings: the keys given replace the saved ones, the rest are left alone. */
export const SettingsPatchSchema = SettingsSchema.partial()
export type SettingsPatch = z.infer<typeof SettingsPatchSchema>

export const DEFAULT_SHORTCUT = 'Control+Option+Space'

// ── Request bodies ───────────────────────────────────────────────────

export const CreateSessionBodySchema = z.object({
  projectId: Id.optional(),
  title: z.string().optional(),
})
export type CreateSessionBody = z.infer<typeof CreateSessionBodySchema>

/** Make a new folder (`create`) or adopt an existing one (`select`). */
export const CreateProjectBodySchema = z.discriminatedUnion('mode', [
  z.object({
    mode: z.literal('create'),
    name: z.string().min(1).max(200),
    /** Where to make it; default is the SIRUS folder in the user's home. */
    parent: z.string().min(1).max(4096).optional(),
  }),
  z.object({
    mode: z.literal('select'),
    folder: z.string().min(1).max(4096),
    /** Defaults to the folder's own name. */
    name: z.string().min(1).max(200).optional(),
  }),
])
export type CreateProjectBody = z.infer<typeof CreateProjectBodySchema>

export const RenameProjectBodySchema = z.object({ name: z.string().min(1).max(200) })
export type RenameProjectBody = z.infer<typeof RenameProjectBodySchema>

export const PatchSessionBodySchema = z.object({
  title: z.string().optional(),
  projectId: Id.optional(),
  /** Change how much this chat asks first; takes effect from its next turn. */
  mode: PermissionModeSchema.optional(),
})
export type PatchSessionBody = z.infer<typeof PatchSessionBodySchema>

export const StartTurnBodySchema = z.object({
  text: z.string().min(1),
  model: z.string().min(1).optional(),
  numCtx: z.number().int().positive().optional(),
  callMode: CallModeSchema.optional(),
  skill: SkillSchema.optional(),
  /** A user skill to follow this turn (the "+" menu). A leading `/name` in `text` does the same. */
  userSkill: z.string().min(1).max(64).optional(),
  orchestrator: z.boolean().optional(),
})
export type StartTurnBody = z.infer<typeof StartTurnBodySchema>

/** A user skill as the app lists it. A skill that cannot be used has `problems` and is off. */
export const SkillInfoSchema = z.object({
  name: z.string(),
  description: z.string(),
  source: z.enum(['global', 'project']),
  folder: z.string(),
  enabled: z.boolean(),
  /** False for a project's skill until the project is trusted for skills. */
  trusted: z.boolean(),
  problems: z.array(z.string()).optional(),
})
export type SkillInfo = z.infer<typeof SkillInfoSchema>

/** The skills, and the folder the global ones live in (made when it is not there). */
export const SkillsResponseSchema = z.object({
  globalDir: z.string(),
  skills: z.array(SkillInfoSchema),
})
export type SkillsResponse = z.infer<typeof SkillsResponseSchema>

export const SkillsQuerySchema = z.object({ projectId: z.string().min(1).optional() })
export type SkillsQuery = z.infer<typeof SkillsQuerySchema>

/** Make `<home>/SIRUS/Skills/<name>/SKILL.md`. The name mirrors the core's own rule. */
export const CreateSkillBodySchema = z.object({
  name: z
    .string()
    .min(1)
    .max(64)
    .regex(/^[a-z0-9][a-z0-9-]*$/, 'lowercase letters, digits and hyphens only'),
  description: z.string().min(1).max(1024),
})
export type CreateSkillBody = z.infer<typeof CreateSkillBodySchema>

export const StartTurnResponseSchema = z.object({ turnId: Id })
export type StartTurnResponse = z.infer<typeof StartTurnResponseSchema>

export const ApprovalAnswerBodySchema = z.object({
  askId: Id,
  kind: z.literal('approval'),
  decision: z.enum(['approve_all', 'deny_all', 'partial']).optional(),
  itemIds: z.array(Id).optional(),
  text: z.string().optional(),
})

export const QuestionAnswerBodySchema = z.object({
  askId: Id,
  kind: z.literal('question'),
  text: z.string().optional(),
  choice: Id.optional(),
})

export const AnswerBodySchema = z.discriminatedUnion('kind', [
  ApprovalAnswerBodySchema,
  QuestionAnswerBodySchema,
])
export type AnswerBody = z.infer<typeof AnswerBodySchema>

export const SteerBodySchema = z.object({ text: z.string().min(1) })
export type SteerBody = z.infer<typeof SteerBodySchema>

// ── Stream ───────────────────────────────────────────────────────────

/** `event: turn` data. */
export const TurnEnvelopeSchema = z.object({ sessionId: Id, event: TurnEventSchema })
export type TurnEnvelope = z.infer<typeof TurnEnvelopeSchema>

/** `event: session` data. */
export const SessionUpdateSchema = SessionSummarySchema
export type SessionUpdate = SessionSummary

/** `event: session-removed` data: the chat was deleted. */
export const SessionRemovedSchema = z.object({ sessionId: Id })
export type SessionRemoved = z.infer<typeof SessionRemovedSchema>

/** `event: project-changed` data: a project was made or renamed (here or in another window). */
export const ProjectChangedSchema = ProjectSummarySchema
export type ProjectChanged = ProjectSummary

/** `event: project-removed` data: the project was removed; its chats moved to General. */
export const ProjectRemovedSchema = z.object({ projectId: Id })
export type ProjectRemoved = z.infer<typeof ProjectRemovedSchema>
