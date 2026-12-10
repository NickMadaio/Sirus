export { createComputerTools } from './create-computer-tools.js'
export {
  COMPUTER_TOOL_INTENTS,
  changesApps,
  readOnlyTools,
  type ToolIntent,
} from './computer-tools.js'
export { whileAsking } from './waiting.js'
export {
  createObservationMemory,
  type ComputerDeps,
  type ObservationMemory,
} from './computer-runtime.js'

export {
  createHelperClient,
  HelperError,
  type HelperClient,
  type HelperTransport,
} from './helper-client.js'
export { ACCESSIBILITY_MISSING_MESSAGE, permissionMessage } from './permission-message.js'
export { spawnHelperTransport } from './spawn-helper-transport.js'
export {
  HELPER_METHODS,
  type ActParams,
  type HelperMethod,
  type HelperParams,
  type HelperResult,
  type OcrBox,
  type SnapshotNode,
} from './helper-protocol.js'

export {
  DEFAULT_DENY_LIST,
  DenyListSchema,
  extendDenyList,
  matchDenyList,
  type AppRef,
  type DenyList,
} from './deny-list.js'
export {
  GrantSchema,
  buildAccessRequest,
  decideAppAccess,
  grantFromVerdict,
  type AccessDecision,
  type Grant,
  type Intent,
} from './app-permissions.js'
export {
  createAppBroker,
  createGrantStore,
  type AppBroker,
  type GrantPersistence,
  type GrantStore,
} from './grant-store.js'
export {
  classifyAction,
  SENSITIVE_WORDS,
  type ActionDescription,
  type SensitiveCategory,
  type SensitiveVerdict,
} from './sensitive-actions.js'

export { chooseObservation, type PerceptionChoice, type PerceptionState } from './perception.js'
export {
  diffObservations,
  renderDiff,
  renderUpdate,
  type ObservationDiff,
} from './observation-diff.js'
export {
  observationFromOcr,
  observationFromSnapshot,
  renderObservation,
  type Observation,
  type ObservationSource,
  type ObservedNode,
} from './observation.js'

export * from './awareness/index.js'
export {
  createLookAtScreenTool,
  MAX_SCREEN_CHARS,
  SCREEN_PERMISSION_MESSAGE,
  type LookAtScreenDeps,
} from './look-at-screen.js'
export { createWindowTitleReader, type TitledApp } from './window-title.js'
export { denyReason } from './deny-list.js'
