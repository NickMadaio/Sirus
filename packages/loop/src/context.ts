import {
  resolveTurnOptions,
  toIsoTimestamp,
  type ChatMessage,
  type ResolvedTurnOptions,
  type ToolSpec,
  type TraceKind,
  type TurnDeps,
  type TurnInput,
} from '@sirus/contracts'
import { strategyFor, type CallModeStrategy } from './modes/index.js'
import type { CallCounts } from './guards.js'

/** What a turn did, reported in `turn.state` and the trace. */
export interface TurnStats {
  readonly steps: number
  readonly toolCalls: number
  readonly repairs: number
  readonly promptTokens: number
  readonly evalTokens: number
}

/** Everything that changes as a turn goes on. Each step builds a new one. */
export interface LoopState {
  readonly messages: readonly ChatMessage[]
  readonly callCounts: CallCounts
  readonly usedCallIds: ReadonlySet<string>
  readonly stats: TurnStats
  /** Approval cards and questions spent against the ask budget. */
  readonly asksUsed: number
  /** The names of the tools that ran, in order. */
  readonly ran: readonly string[]
}

/** What stays fixed for the whole turn. */
export interface TurnContext {
  readonly input: TurnInput
  readonly deps: TurnDeps
  readonly options: ResolvedTurnOptions
  readonly strategy: CallModeStrategy
  /** The tools the model is offered (none in `chatOnly`). */
  readonly specs: readonly ToolSpec[]
  readonly startedAt: number
  trace(kind: TraceKind, data: Record<string, unknown>): void
}

export const EMPTY_STATS: TurnStats = Object.freeze({
  steps: 0,
  toolCalls: 0,
  repairs: 0,
  promptTokens: 0,
  evalTokens: 0,
})

/** Messages the model starts from: the mode's system prompt, earlier history, then the new text. */
function openingMessages(input: TurnInput, system: string): readonly ChatMessage[] {
  const history = input.history.filter((message) => message.role !== 'system')
  return [
    { role: 'system', content: system },
    ...history,
    { role: 'user', content: input.modelText ?? input.text },
  ]
}

export function createContext(input: TurnInput, deps: TurnDeps): TurnContext {
  const options = resolveTurnOptions(input, deps.profile)
  const strategy = strategyFor(options.callMode)
  const specs = options.callMode === 'chatOnly' ? [] : deps.tools.specs()
  return {
    input,
    deps,
    options,
    strategy,
    specs,
    startedAt: deps.clock.now(),
    trace: (kind, data) => {
      const ts = toIsoTimestamp(deps.clock.now())
      deps.trace.write({ ts, turnId: input.turnId, kind, data })
    },
  }
}

export function initialState(ctx: TurnContext): LoopState {
  const base = ctx.strategy.systemPrompt(ctx.specs)
  const system =
    ctx.input.systemPrompt === undefined ? base : `${base}\n\n${ctx.input.systemPrompt}`
  return {
    messages: openingMessages(ctx.input, system),
    callCounts: new Map(),
    usedCallIds: new Set(),
    stats: EMPTY_STATS,
    asksUsed: 0,
    ran: [],
  }
}

export function withMessages(state: LoopState, added: readonly ChatMessage[]): LoopState {
  return { ...state, messages: [...state.messages, ...added] }
}

export function withStats(state: LoopState, change: Partial<TurnStats>): LoopState {
  const { stats } = state
  const next: TurnStats = {
    steps: stats.steps + (change.steps ?? 0),
    toolCalls: stats.toolCalls + (change.toolCalls ?? 0),
    repairs: stats.repairs + (change.repairs ?? 0),
    promptTokens: stats.promptTokens + (change.promptTokens ?? 0),
    evalTokens: stats.evalTokens + (change.evalTokens ?? 0),
  }
  return { ...state, stats: next }
}
