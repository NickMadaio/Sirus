export { createSetupService, type SetupService } from './service.js'
export type { Env, SetupDeps, SettingsPort } from './types.js'
export {
  createSettingsFilePort,
  defaultSettings,
  readSettingsFile,
  withSettingsLock,
  writeSettingsFile,
} from './settings-file.js'
export { TRY_IT_QUESTION, statusOf, withSetupFinished, withStepCompleted } from './setup-state.js'
export { STARTER_TIERS, STARTER_LABEL, OLLAMA_INSTALL, starterSetFor } from './starter-set.js'
export { detectRuntimes, runtimeAddresses, runtimeSettingsFor } from './runtime-detect.js'
export { SCAN_EXPLANATION, defaultBrainPath, expandHome } from './brain-step.js'
export { KEYS_NOTE, FALLBACK_NOTE } from './search-step.js'
export { X_NOTE, REDDIT_NOTE, CLOUD_NOTE } from './accounts-step.js'
export { MAC_EXPLANATION, OTHER_EXPLANATION } from './permissions-step.js'
export {
  BUILTIN_MODEL,
  BUILTIN_MODEL_LOW_MEMORY,
  BUILTIN_NUM_CTX,
  LOW_MEMORY_BYTES,
  builtinModelFor,
  type BuiltinModel,
} from './builtin-model.js'
