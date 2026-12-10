export { createPlatform } from './platform.js'
export { resolveAppDataDir } from './data-dir.js'
export { nodeExec } from './exec.js'
export { moduleDirOf } from './module-dir.js'
export type { ModuleDirEnv } from './module-dir.js'
export type {
  Clipboard,
  Env,
  ExecFn,
  ExecOptions,
  ExecResult,
  OsInfo,
  OsName,
  Platform,
  PlatformOptions,
} from './types.js'
export {
  cacheSecrets,
  createMacKeychain,
  createSecretStore,
  SECRET_SERVICE,
  unsupportedSecretStore,
  type SecretCacheOptions,
  type SecretStore,
} from './secrets.js'
export { availableMemoryBytes, parseVmStat, type AvailableMemoryInput } from './memory.js'
