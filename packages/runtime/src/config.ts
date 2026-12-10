import { isAbsolute } from 'node:path'
import { z } from 'zod'
import { DEFAULT_PERMISSION_MODE, PermissionModeSchema } from '@sirus/contracts'
import { DECISION_TIMEOUT_MS, DecisionModelNameSchema } from '@sirus/decision'
import { RoleAssignmentsSchema } from '@sirus/router'
import { MAX_SKILL_SETTING_ENTRIES } from './user-skills/skill-format.js'

export const RUNTIME_KINDS = ['ollama', 'openai-compatible'] as const

/** Which model runtime to talk to. */
export const RuntimeSettingsSchema = z.strictObject({
  kind: z.enum(RUNTIME_KINDS),
  baseUrl: z.url({ protocol: /^https?$/ }),
  apiKey: z.string().min(1).optional(),
})

export type RuntimeSettings = z.infer<typeof RuntimeSettingsSchema>

/**
 * Search settings. The keys for the optional keyed providers come from the caller's own config
 * (never a file). `cloudKeyless` allows the keyless Tavily service, which sends the query to
 * Tavily; `browserFallback` allows SIRUS's own browser as the last resort once it is installed.
 */
export const SearchKeysSchema = z.strictObject({
  braveApiKey: z.string().min(1).optional(),
  tavilyApiKey: z.string().min(1).optional(),
  exaApiKey: z.string().min(1).optional(),
  /** On unless false. */
  cloudKeyless: z.boolean().optional(),
  /** On unless false. */
  browserFallback: z.boolean().optional(),
})

/**
 * What a `SirusCore` is built from. All plain data, so a surface can load it from settings.
 * Test doubles (clock, ids, exec, fetch, provider) are `SirusCoreDeps`, not config.
 */
export const SirusCoreConfigSchema = z.strictObject({
  runtime: RuntimeSettingsSchema,
  /** SIRUS's data folder: profiles, traces, sessions, checkpoints and the trash live here. */
  dataDir: z.string().min(1).refine(isAbsolute, { error: 'must be an absolute path' }),
  /** Absolute folders SIRUS may change freely. The first is the working folder of a turn. */
  workspaceRoots: z
    .array(z.string().min(1).refine(isAbsolute, { error: 'must be an absolute path' }))
    .min(1),
  /**
   * Where chats with no project work. Default `<home>/SIRUS/General`; the command line sets it to
   * the folder it was started in.
   */
  generalFolder: z
    .string()
    .min(1)
    .refine(isAbsolute, { error: 'must be an absolute path' })
    .optional(),
  /** A SearXNG to use. When absent, localhost:8888 and :8080 are tried. */
  searxngUrl: z.url({ protocol: /^https?$/ }).optional(),
  /** Allow the keyless `ddgs` fallback (needs `uv`). */
  ddgs: z.boolean().default(true),
  search: SearchKeysSchema.default({}),
  /** Used when a turn names no model. Else the first loaded chat model. */
  defaultModel: z.string().min(1).optional(),
  /** Seconds to keep a model SIRUS loads; -1 forever. Never shortens another app's model. */
  keepAliveSeconds: z.number().int().positive().or(z.literal(-1)).default(1800),
  /** Let a turn load a model that is not loaded, or reload it at another context. */
  allowColdLoad: z.boolean().default(false),
  /** User policy layers (validated by the policy package). */
  rules: z.unknown().optional(),
  /** Which installed model fills each router role (small, standard, large, coder, vision). */
  roles: RoleAssignmentsSchema.optional(),
  /**
   * The decision model that routes in orchestrator mode (Ollama only). Where it is absent, or
   * not installed, the rule router decides alone.
   */
  decision: z
    .strictObject({
      /** A local model only: a cloud model would read every request off this machine. */
      model: DecisionModelNameSchema,
      /** The call's budget in milliseconds; over it, the rules decide. */
      timeoutMs: z.number().int().min(100).max(30_000).default(DECISION_TIMEOUT_MS.turn),
      /** Ask twice with the options reversed and average, because these models favour the first. */
      shuffle: z.boolean().default(true),
      /** Load the model in the background when the core starts (the orchestrator is on). */
      warm: z.boolean().default(true),
    })
    .optional(),
  /** Social search: X (Twitter) stays off unless the user turns it on. */
  social: z.strictObject({ x: z.boolean().default(false) }).optional(),
  /** The user's changes to the router's policy table (validated by the router package). */
  routerPolicy: z.unknown().optional(),
  /** Context compaction: when a chat passes `threshold` of the window, old turns are summarized. */
  compaction: z
    .strictObject({
      enabled: z.boolean().default(true),
      /** The share of the context window that triggers it. */
      threshold: z.number().min(0.3).max(0.95).default(0.7),
      /** The last this-many turns stay word for word. */
      keepTurns: z.number().int().min(1).max(50).default(6),
    })
    .optional(),
  /** Computer use (macOS only). Off unless the user turns it on; asks per app either way. */
  computer: z
    .strictObject({
      enabled: z.boolean().default(false),
      /** The native helper's executable. When absent SIRUS looks in the usual places. */
      helperPath: z
        .string()
        .min(1)
        .refine(isAbsolute, { error: 'must be an absolute path' })
        .optional(),
    })
    .optional(),
  /**
   * Screen viewing (macOS only): `look_at_screen` reads the front window as text when asked. Off
   * unless the user turns it on. It is separate from `computer`: viewing never needs control.
   */
  screen: z.strictObject({ enabled: z.boolean().default(false) }).optional(),
  /** How much SIRUS asks first, for a chat with no mode of its own. */
  permissions: z
    .strictObject({ defaultMode: PermissionModeSchema.default(DEFAULT_PERMISSION_MODE) })
    .optional(),
  /**
   * SIRUS's own headless browser (render fallback for `read_page`, and the `browser_*` tools).
   * Off unless the user turns it on; even then Chromium is only downloaded when they ask for it.
   */
  browser: z.strictObject({ enabled: z.boolean().default(false) }).optional(),
  /**
   * The user's skills (folders with a SKILL.md). `disabled` lists names left out of the prompt and
   * refused by `use_skill`. `globalDir` replaces `<home>/SIRUS/Skills` (tests).
   */
  skills: z
    .strictObject({
      disabled: z.array(z.string().min(1)).max(MAX_SKILL_SETTING_ENTRIES).default([]),
      /** Ids of the projects whose own `.sirus/skills` the user trusts. */
      trustedProjects: z.array(z.string().min(1)).max(MAX_SKILL_SETTING_ENTRIES).default([]),
      globalDir: z
        .string()
        .min(1)
        .refine(isAbsolute, { error: 'must be an absolute path' })
        .optional(),
    })
    .optional(),
})

export type SirusCoreConfig = z.output<typeof SirusCoreConfigSchema>
export type SirusCoreConfigInput = z.input<typeof SirusCoreConfigSchema>

/** The skills a turn can run with. `auto` picks one from the message (the router's policy table). */
export const SKILLS = ['auto', 'chat', 'code', 'research', 'computer'] as const
export const SkillSchema = z.enum(SKILLS)
export type Skill = z.infer<typeof SkillSchema>
export type ConcreteSkill = Exclude<Skill, 'auto'>
