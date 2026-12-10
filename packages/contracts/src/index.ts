// Shared building blocks
export {
  IdSchema,
  IsoTimestampSchema,
  JsonObjectSchema,
  JsonSchemaObjectSchema,
  hasUniqueValues,
  type Contract,
  type DeepReadonly,
  type JsonObject,
  type JsonSchemaObject,
} from './primitives.js'
export { parseContract } from './parse.js'
export {
  SIRUS_ERROR_CODES,
  SirusError,
  SirusErrorCodeSchema,
  SirusErrorDataSchema,
  isSirusError,
  toSirusError,
  type SirusErrorCode,
  type SirusErrorData,
  type SirusErrorOptions,
} from './errors.js'
export { createFixedClock, systemClock, toIsoTimestamp, type Clock } from './clock.js'
export { createSequentialIdGen, randomIdGen, type IdGen } from './id-gen.js'

// Model I/O
export {
  AssistantMessageSchema,
  ChatMessageSchema,
  ChatRoleSchema,
  SystemMessageSchema,
  ToolMessageSchema,
  UserMessageSchema,
  type AssistantMessage,
  type ChatMessage,
  type ChatRole,
  type SystemMessage,
  type ToolMessage,
  type UserMessage,
} from './chat-message.js'
export {
  ChatRequestSchema,
  OutputFormatSchema,
  ThinkSchema,
  type ChatRequest,
  type OutputFormat,
  type Think,
} from './chat-request.js'
export {
  ChatStatsSchema,
  DONE_REASONS,
  DoneReasonSchema,
  ProviderChunkSchema,
  type ChatStats,
  type DoneReason,
  type ProviderChunk,
} from './provider-chunk.js'
export { ToolCallSchema, type ToolCall } from './tool-call.js'
export { ToolNameSchema, ToolSpecSchema, type ToolSpec } from './tool-spec.js'

// Models, providers and profiles
export {
  DigestSchema,
  LoadedModelSchema,
  ModelCapabilitiesSchema,
  ModelDetailsSchema,
  ModelInfoSchema,
  ModelRefSchema,
  type LoadedModel,
  type ModelCapabilities,
  type ModelDetails,
  type ModelInfo,
  type ModelRef,
} from './model-info.js'
export {
  PROVIDER_KINDS,
  ProviderKindSchema,
  type ModelProvider,
  type PullProgress,
  type ProviderKind,
} from './model-provider.js'
export {
  CALL_MODES,
  CallModeSchema,
  lowerCallMode,
  meetsCallMode,
  type CallMode,
} from './call-mode.js'
export {
  COMPACTION_THRESHOLD,
  MIN_AGENT_NUM_CTX,
  MODEL_TIERS,
  ModelTierSchema,
  TIER_DEFAULTS,
  type ModelTier,
  type TierDefaults,
} from './model-tier.js'
export {
  PROBE_TEST_IDS,
  ProbeTestIdSchema,
  ProbeTestResultSchema,
  type ProbeTestId,
  type ProbeTestResult,
} from './probe-result.js'
export {
  EditFormatSchema,
  ModelProfileSchema,
  ParallelCallsSchema,
  SamplingSchema,
  ThinkLevelSchema,
  ThinkingSupportSchema,
  profileFileName,
  type EditFormat,
  type ModelProfile,
  type ParallelCalls,
  type Sampling,
  type ThinkLevel,
  type ThinkingSupport,
} from './model-profile.js'

// Tools and permissions
export {
  DEFAULT_PERMISSION_MODE,
  PERMISSION_MODES,
  PermissionModeSchema,
  PermissionTierSchema,
  PolicyDecisionSchema,
  SideEffectsSchema,
  tierDecision,
  type PermissionMode,
  type PermissionTier,
  type PolicyDecision,
  type SideEffects,
} from './permission.js'
export {
  ToolErrorSchema,
  ToolResultSchema,
  toolError,
  toolOk,
  type ToolError,
  type ToolErrorOptions,
  type ToolOkOptions,
  type ToolResult,
} from './tool-result.js'
export {
  defineTool,
  type DefineToolOptions,
  type ToolContext,
  type ToolDefinition,
} from './tool-definition.js'
export { createToolRegistry, type ToolRegistry } from './tool-registry.js'

// Approvals and questions
export {
  ApprovalItemSchema,
  ApprovalRequestSchema,
  ApprovalScopeSchema,
  ApprovalVerdictSchema,
  ItemVerdictSchema,
  MAX_DIFF_CHARS,
  RiskSchema,
  resolveApproval,
  withoutDiffs,
  type ApprovalItem,
  type ApprovalRequest,
  type ApprovalScope,
  type ApprovalVerdict,
  type ItemVerdict,
  type Risk,
} from './approval.js'
export {
  AnswerSchema,
  QuestionChoiceSchema,
  QuestionSchema,
  validateAnswer,
  type Answer,
  type Question,
  type QuestionChoice,
} from './question.js'
export {
  AskRequestSchema,
  AskResponseSchema,
  askApproval,
  askQuestion,
  type ApprovalOutcome,
  type Ask,
  type AskRequest,
  type AskResponse,
} from './ask.js'

// Trace
export {
  TRACE_KINDS,
  TraceKindSchema,
  TraceRecordSchema,
  createMemoryTraceSink,
  nullTraceSink,
  type MemoryTraceSink,
  type TraceKind,
  type TraceRecord,
  type TraceSink,
} from './trace.js'

// Turns
export { TURN_STATES, TurnStateSchema, isTerminalTurnState, type TurnState } from './turn-state.js'
export {
  PlanSchema,
  PlanStepSchema,
  STEP_STATUSES,
  StepStatusSchema,
  type Plan,
  type PlanStep,
  type StepStatus,
} from './plan.js'
export {
  ARTIFACT_KINDS,
  ArtifactKindSchema,
  ArtifactSchema,
  SourceSchema,
  type Artifact,
  type ArtifactKind,
  type Source,
} from './artifact.js'
export {
  TURN_ENDINGS,
  TurnEndingSchema,
  TurnResultSchema,
  TurnStatsSchema,
  type TurnEnding,
  type TurnResult,
  type TurnStats,
} from './turn-result.js'
export {
  TURN_EVENT_TYPES,
  TurnEventEnvelopeSchema,
  TurnEventSchema,
  RouteRecordSchema,
  forPersistence,
  type RouteRecord,
  type TurnEvent,
  type TurnEventEnvelope,
  type TurnEventOf,
  type TurnEventPayload,
  type TurnEventType,
} from './turn-event.js'
export {
  createEventSequencer,
  type EventSequencerOptions,
  type EventStamper,
} from './turn-event-sequencer.js'
export { checkTurnStream } from './turn-stream.js'
export { compactionNote } from './compaction-note.js'
export {
  TURN_COMMAND_TYPES,
  TurnCommandSchema,
  type TurnCommand,
  type TurnCommandType,
} from './turn-command.js'
export {
  DEFAULT_ASK_BUDGET,
  LOOP_LIMITS,
  TurnInputSchema,
  TurnOptionsSchema,
  resolveTurnOptions,
  type ResolvedTurnOptions,
  type TurnInput,
  type TurnOptions,
} from './turn-input.js'
export type { PolicyGate, RunTurn, TurnDeps, TurnInbox } from './run-turn.js'
export { TaskProgressSchema, TaskRecordSchema, type TaskRecord } from './task-record.js'

// JSON Schema publishing
export {
  CONTRACT_NAMES,
  buildJsonSchemas,
  schemaFileName,
  serializeSchema,
  type ContractName,
  type JsonSchema,
} from './json-schema.js'
export { SurfaceClaimSchema, type SurfaceClaim } from './surface-claim.js'
export {
  MODEL_OWNERS,
  MemoryModelSchema,
  ModelOwnerSchema,
  SystemMemorySchema,
  type MemoryModel,
  type ModelOwner,
  type SystemMemory,
} from './system-memory.js'
export {
  LocalModelNameSchema,
  PullModelNameSchema,
  isCloudModelName,
  type PullModelName,
} from './model-name.js'
export {
  LoadRequestSchema,
  NUM_CTX_MAX,
  NUM_CTX_MIN,
  NumCtxSchema,
  type LoadRequest,
} from './load-request.js'
