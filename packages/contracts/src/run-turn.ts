import type { Ask } from './ask.js'
import type { Clock } from './clock.js'
import type { IdGen } from './id-gen.js'
import type { ModelProfile } from './model-profile.js'
import type { ModelProvider } from './model-provider.js'
import type { PolicyDecision } from './permission.js'
import type { ToolCall } from './tool-call.js'
import type { ToolDefinition } from './tool-definition.js'
import type { ToolRegistry } from './tool-registry.js'
import type { TraceSink } from './trace.js'
import type { TurnCommand } from './turn-command.js'
import type { TurnEvent } from './turn-event.js'
import type { TurnInput } from './turn-input.js'

/** Decides whether a validated call may run. Without one, the tool's own tier decides. */
export interface PolicyGate {
  decide(call: ToolCall, tool: ToolDefinition, input: TurnInput): Promise<PolicyDecision>
}

/** Commands that arrived while the turn was running, drained at each step boundary. */
export interface TurnInbox {
  drain(): readonly TurnCommand[]
}

/** Everything a turn needs from outside. Inject fakes for deterministic tests. */
export interface TurnDeps {
  readonly provider: ModelProvider
  readonly tools: ToolRegistry
  readonly profile: ModelProfile
  readonly trace: TraceSink
  readonly clock: Clock
  readonly idGen: IdGen
  /** Put a question or approval card in front of the user and wait. */
  readonly ask: Ask
  /** Aborting it cancels the turn: the loop ends with `final` (cancelled) and `turn.state` cancelled. */
  readonly signal: AbortSignal
  readonly policy?: PolicyGate
  readonly inbox?: TurnInbox
}

/**
 * Run one turn. The stream obeys `checkTurnStream`: `turn.started` first,
 * gapless seq, exactly one `final`, a terminal `turn.state` last. Failures
 * become `error` + `final` events; the iterator itself throws only for bugs.
 * Implemented by the loop package.
 */
export type RunTurn = (input: TurnInput, deps: TurnDeps) => AsyncIterable<TurnEvent>
