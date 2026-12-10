import { z } from 'zod'

/** The first-run steps, in order. `done` is the "try it" screen. */
export const SETUP_STEPS = ['models', 'brain', 'search', 'accounts', 'permissions', 'done'] as const
export const SetupStepSchema = z.enum(SETUP_STEPS)
export type SetupStep = z.infer<typeof SetupStepSchema>

/** What the core remembers about setup, inside the app settings (no secrets). */
export const SetupRecordSchema = z.object({
  /** Steps the user finished or skipped. A skipped step counts: it can be redone later. */
  completedSteps: z.array(SetupStepSchema),
  /** Set when the user reaches the end. Until then the app opens the setup flow. */
  completedAt: z.iso.datetime().optional(),
})
export type SetupRecord = z.infer<typeof SetupRecordSchema>

export const SetupStatusSchema = z.object({
  firstRunNeeded: z.boolean(),
  completedSteps: z.array(SetupStepSchema),
  completedAt: z.iso.datetime().optional(),
  /** The short research question the last step offers. */
  tryIt: z.object({ question: z.string().min(1) }),
})
export type SetupStatus = z.infer<typeof SetupStatusSchema>

// ── Models ───────────────────────────────────────────────────────────

export const RUNTIME_CHOICES = ['ollama', 'llama-server', 'lm-studio'] as const
export const RuntimeChoiceSchema = z.enum(RUNTIME_CHOICES)
export type RuntimeChoice = z.infer<typeof RuntimeChoiceSchema>

export const DetectedRuntimeSchema = z.object({
  kind: RuntimeChoiceSchema,
  name: z.string().min(1),
  baseUrl: z.string().min(1),
  reachable: z.boolean(),
  version: z.string().optional(),
  modelCount: z.number().int().nonnegative().optional(),
  /** The one SIRUS is set to use. */
  selected: z.boolean(),
})
export type DetectedRuntime = z.infer<typeof DetectedRuntimeSchema>

export const ProbeStateSchema = z.enum(['probed', 'idle', 'running', 'failed'])
export type ProbeState = z.infer<typeof ProbeStateSchema>

export const SetupModelSchema = z.object({
  name: z.string().min(1),
  sizeBytes: z.number().int().nonnegative(),
  loaded: z.boolean(),
  embedding: z.boolean(),
  /** `probed` has a saved profile; `idle` can be probed (a loaded model needs no extra load). */
  probe: ProbeStateSchema,
  probeMessage: z.string().optional(),
  profile: z
    .object({ callMode: z.string(), tier: z.string(), toolBudget: z.number().int().positive() })
    .optional(),
})
export type SetupModel = z.infer<typeof SetupModelSchema>

export const StarterModelSchema = z.object({
  name: z.string().min(1),
  approxGb: z.number().positive(),
  role: z.enum(['small', 'standard', 'large']),
  /** What it is good for: chat, writing code, or reading images. */
  kind: z.enum(['chat', 'coder', 'vision']),
  note: z.string(),
  /** How it sits on this machine: with room to spare, or a tight fit. */
  fit: z.enum(['comfortable', 'tight']),
  /** Already downloaded. */
  installed: z.boolean(),
  /** The command that does the same by hand. SIRUS downloads only on a click. */
  pullCommand: z.string().min(1),
  /** One of the SIRUS picks: a small curated set, shown first. */
  pick: z.literal(true).optional(),
  /** Present when this is a faster Mac build (Ollama's MLX tag) offered in place of the GGUF one. */
  build: z.enum(['mlx']).optional(),
  /** A short line about the build this machine gets (why it is faster, or why it is not). */
  hint: z.string().min(1).optional(),
  /** The installed tag when it is another build of the same model (GGUF vs MLX or MTP). */
  installedAs: z.string().min(1).optional(),
})
export type StarterModel = z.infer<typeof StarterModelSchema>

export const StarterSetSchema = z.object({
  memoryGb: z.number().nonnegative(),
  /** Always worded as an example, because the catalogue changes. */
  label: z.string().min(1),
  models: z.array(StarterModelSchema),
})
export type StarterSet = z.infer<typeof StarterSetSchema>

export const InstallHelpSchema = z.object({
  name: z.string().min(1),
  url: z.string().min(1),
  steps: z.array(z.string()),
})
export type InstallHelp = z.infer<typeof InstallHelpSchema>

/** SIRUS's orchestrator: the small decision model that routes each request. Downloaded only on a click. */
export const OrchestratorOfferSchema = z.object({
  name: z.string().min(1),
  /** About how many MB the download is; 0 when unknown. */
  approxMb: z.number().nonnegative(),
  installed: z.boolean(),
})
export type OrchestratorOffer = z.infer<typeof OrchestratorOfferSchema>

export const SetupModelsSchema = z.object({
  runtimes: z.array(DetectedRuntimeSchema),
  models: z.array(SetupModelSchema),
  /** The decision model that routes requests; offered as "Get it" until installed. */
  orchestrator: OrchestratorOfferSchema.optional(),
  /** Present when no runtime answered. */
  install: InstallHelpSchema.optional(),
  /** Suggested models for this machine's memory; present when a runtime answered. */
  starterSet: StarterSetSchema.optional(),
  /** True while any probe is still running. */
  probing: z.boolean(),
})
export type SetupModels = z.infer<typeof SetupModelsSchema>

export const UseRuntimeBodySchema = z.object({ runtime: RuntimeChoiceSchema })
export type UseRuntimeBody = z.infer<typeof UseRuntimeBodySchema>

/** With no `model`, SIRUS probes the models that are already loaded (never loading another). */
export const SetupProbeBodySchema = z.object({
  model: z.string().min(1).optional(),
  /** The user said yes to loading a model that is not loaded. */
  allowLoad: z.boolean().optional(),
})
export type SetupProbeBody = z.infer<typeof SetupProbeBodySchema>

export const SetupProbeResultSchema = z.object({
  status: z.enum(['started', 'needs_consent', 'refused', 'nothing_to_do']),
  message: z.string(),
  started: z.array(z.string()),
})
export type SetupProbeResult = z.infer<typeof SetupProbeResultSchema>

// ── Brain ────────────────────────────────────────────────────────────

export const BrainInfoSchema = z.object({
  path: z.string().min(1),
  id: z.string().min(1),
  mode: z.enum(['created', 'adopted']),
  readOnly: z.boolean(),
  /** What to call it: "<Creator>'s brain" for a marked brain, else the folder's name. */
  name: z.string().min(1).optional(),
})
export type BrainInfo = z.infer<typeof BrainInfoSchema>

export const BrainCandidateSchema = z.object({
  path: z.string().min(1),
  /** A marked brain has an id; an unmarked folder has none until the user adopts it. */
  id: z.string().min(1).optional(),
  /** `brain` has a marker and is used as it is; `folder` is a notes folder SIRUS would adopt. */
  kind: z.enum(['brain', 'folder']),
  name: z.string().min(1),
  noteCount: z.number().int().nonnegative(),
  lastModifiedMs: z.number().nonnegative(),
})

export const SetupBrainQuerySchema = z.object({ scan: z.enum(['0', '1']).optional() })

export const SetupBrainFindSchema = z.object({
  status: z.enum(['found', 'choose', 'unavailable', 'none']),
  reason: z.string(),
  brain: BrainInfoSchema.optional(),
  /** Where a found brain came from. Only one found by the scan still has to be saved. */
  source: z.enum(['settings', 'locator', 'scan']).optional(),
  candidates: z.array(BrainCandidateSchema),
  unavailablePath: z.string().optional(),
  /** Where "Create" puts a new brain unless the user picks a folder. */
  defaultPath: z.string().min(1),
  /** True when the Documents scan was run (it needs the user's say-so). */
  scanned: z.boolean(),
  /** A note when the default folder is likely synced. */
  syncNote: z.string().optional(),
})
export type SetupBrainFind = z.infer<typeof SetupBrainFindSchema>

export const BRAIN_ACTIONS = ['create', 'adopt', 'locate'] as const
export const SetupBrainBodySchema = z.object({
  action: z.enum(BRAIN_ACTIONS),
  path: z.string().min(1).max(4096),
  /** The user's yes to adopting a folder that has no notes (.md files) in it. */
  confirmEmpty: z.boolean().optional(),
})
export type SetupBrainBody = z.infer<typeof SetupBrainBodySchema>

export const SetupBrainDoneSchema = z.object({
  brain: BrainInfoSchema,
  locator: z.enum(['written', 'kept-existing', 'skipped', 'failed']),
  notes: z.array(z.string()),
})
export type SetupBrainDone = z.infer<typeof SetupBrainDoneSchema>

// ── Search ───────────────────────────────────────────────────────────

export const SetupSearchQuerySchema = z.object({ url: z.string().min(1).optional() })

export const SetupSearchSchema = z.object({
  searxng: z.object({
    found: z.boolean(),
    url: z.string().optional(),
    tried: z.array(z.string()),
  }),
  fallback: z.object({
    /** Whether the keyless fallback is switched on in settings. */
    enabled: z.boolean(),
    /** Whether SIRUS's own local search tools are installed (a `uv` on PATH does not count). */
    ready: z.boolean().optional(),
    note: z.string(),
  }),
  /** Brave and Tavily keys wait for the OS keychain; nothing is stored in a file. */
  keys: z.object({ supported: z.boolean(), note: z.string() }),
  current: z.object({ searxngUrl: z.string().optional(), ddgs: z.boolean() }),
})
export type SetupSearch = z.infer<typeof SetupSearchSchema>

export const SetupSearchBodySchema = z.object({
  /** An http(s) address of a SearXNG; blank or absent means none. */
  searxngUrl: z.string().max(2048).optional(),
  ddgs: z.boolean(),
})
export type SetupSearchBody = z.infer<typeof SetupSearchBodySchema>

// ── Accounts ─────────────────────────────────────────────────────────

export const SetupAccountsSchema = z.object({
  x: z.object({ enabled: z.boolean(), note: z.string() }),
  reddit: z.object({ available: z.boolean(), note: z.string() }),
  cloud: z.object({ available: z.boolean(), note: z.string() }),
})
export type SetupAccounts = z.infer<typeof SetupAccountsSchema>

export const SetupAccountsBodySchema = z.object({ socialX: z.boolean() })
export type SetupAccountsBody = z.infer<typeof SetupAccountsBodySchema>

// ── Permissions ──────────────────────────────────────────────────────

export const PermissionItemSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  why: z.string().min(1),
})

export const SetupPermissionsSchema = z.object({
  platform: z.string().min(1),
  /** True where the OS asks (macOS). Elsewhere SIRUS's own per-app ask is the only gate. */
  osPrompts: z.boolean(),
  explanation: z.string().min(1),
  items: z.array(PermissionItemSchema),
  /** The default blocked-apps list, read-only here. */
  blockedApps: z.object({
    appNames: z.array(z.string()),
    bundleIds: z.array(z.string()),
    bundlePatterns: z.array(z.string()),
    titleMarkers: z.array(z.string()),
  }),
  computerUse: z.object({ enabled: z.boolean(), helperInstalled: z.boolean() }),
  /** Whether the "check" button can report anything right now. */
  canCheck: z.boolean(),
  checkNote: z.string(),
})
export type SetupPermissions = z.infer<typeof SetupPermissionsSchema>

export const PermissionsCheckSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('unavailable'), reason: z.string() }),
  z.object({
    status: z.literal('checked'),
    accessibility: z.boolean(),
    screenRecording: z.boolean(),
    note: z.string(),
  }),
])
export type PermissionsCheck = z.infer<typeof PermissionsCheckSchema>
