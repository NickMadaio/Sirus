// The composition root: one `createSirusCore(config)` that the CLI and the HTTP server both use.
export {
  createSirusCore,
  type SirusCore,
  type SirusCoreProjects,
  type SirusCoreSessions,
} from './core.js'
export {
  CreateProjectInputSchema,
  GENERAL_PROJECT,
  ProjectRecordSchema,
  type CreateProjectInput,
  type ProjectRecord,
  type ProjectWithCount,
} from './project-store.js'
export {
  RUNTIME_KINDS,
  SKILLS,
  SirusCoreConfigSchema,
  SkillSchema,
  type ConcreteSkill,
  type RuntimeSettings,
  type Skill,
  type SirusCoreConfig,
  type SirusCoreConfigInput,
} from './config.js'
export { dataDirs, type DataDirs, type SirusCoreDeps } from './assemble.js'
export { createBrainSource, type BrainSourceOptions } from './brain-source.js'
export type { BrainAccess } from './session-memory.js'
export {
  AnswerPayloadSchema,
  type AnswerPayload,
  type AnswerResult,
  type Confirmation,
} from './answers.js'
export {
  DEFAULT_PROJECT,
  SessionRecordSchema,
  createSessionStore,
  type ProjectSummary,
  type SessionPatch,
  type SessionRecord,
  type SessionStore,
  type SessionWithEvents,
} from './session-store.js'
export {
  StartTurnOptionsSchema,
  type CoreEvent,
  type Health,
  type SessionSummary,
  type StartTurnOptions,
  type StartedTurn,
} from './turn-types.js'
export {
  summarizeModels,
  type ModelSummary,
  type ModelsReport,
  type ProfileSummary,
} from './models-summary.js'
export { LoadRefusedError } from './target.js'
export { WontFitError, type LoadAssessment, type LoadResult } from './model-loader.js'
export { loadFit, type LoadFitInput } from './load-fit.js'
export { memoryStatus } from './memory-status.js'
export { routeSkill, resolveSkill } from './skills.js'
export {
  checkLoadSafety,
  type LoadGuardInput,
  type LoadGuardResult,
  type LoadRefusalReason,
} from './load-guard.js'
export {
  createDefaultProfile,
  defaultNumCtx,
  type DefaultProfileInputs,
} from './default-profile.js'
export { exchangeMessages, historyBudgetChars, trimHistory } from './history.js'
export { formatBytes } from './format-bytes.js'
export {
  DEFAULT_OLLAMA_URL,
  normalizeOllamaHost,
  ollamaUrlFromEnv,
  resolveSirusHome,
  type PathEnv,
} from './env-defaults.js'
export {
  checkComputerPermissions,
  isHelperInstalled,
  permissionsUnavailable,
  type PermissionsDeps,
  type PermissionsLookup,
  type PermissionsReport,
} from './computer-permissions.js'
export type { SirusCoreSkills } from './user-skills/core-skills.js'
export type { SkillList, SkillListing } from './user-skills/skill-listing.js'
export { CreateSkillInputSchema, type CreateSkillInput } from './user-skills/skill-create.js'
export { SkillNameSchema } from './user-skills/skill-format.js'
export { sampleDecision, SAMPLE_REQUEST, type SampleResult } from './decision-sample.js'
export { type WarmState } from './decision-warmup.js'
