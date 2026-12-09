/** Shapes and small helpers for the scripted core. Tests only. */
import type {
  ApprovalRequest,
  ApprovalVerdict,
  AskRequest,
  TurnEvent,
  TurnEventPayload,
} from '@sirus/contracts'
import type { SessionSummary, SirusCore, StartTurnOptions } from '@sirus/runtime'

/** What a script can do during a turn. */
export interface TurnHandle {
  readonly turnId: string
  readonly sessionId: string
  readonly text: string
  readonly options: StartTurnOptions
  readonly signal: AbortSignal
  readonly emit: (payload: TurnEventPayload) => void
  note(text: string): void
  /** Show a card and wait; returns the approved item ids. Rejects when the turn is cancelled. */
  approve(request: ApprovalRequest): Promise<readonly string[]>
  /** Wait until the test calls `release(name)`. Rejects when the turn is cancelled. */
  gate(name: string): Promise<void>
}

/** Runs the turn; returns the summary of its result. */
export type Script = (turn: TurnHandle) => Promise<string>

export interface ScriptedCore extends SirusCore {
  /** Open a gate a script waits on. */
  release(name: string): void
  /** The text of the user's free-text answers, newest last. */
  answersSeen(): readonly unknown[]
  closed(): boolean
}

export interface ScriptedCoreOptions {
  /** Pick the script for a turn. Default: say a note and finish. */
  readonly script?: (text: string, options: StartTurnOptions) => Script
  /** What "no, only these two" means: the approved ids a model reading of the words gives. */
  readonly readText?: (text: string, request: ApprovalRequest) => readonly string[]
}

export interface Parked {
  readonly request: AskRequest
  readonly settle: (approved: readonly string[]) => void
  readonly confirming?: { readonly askId: string; readonly approved: readonly string[] }
}

export interface Slot {
  readonly session: SessionSummary
  readonly events: readonly TurnEvent[]
}

export const quick: Script = (turn) => {
  turn.note('working on it')
  return Promise.resolve('done')
}

export function verdictFor(request: ApprovalRequest, approved: readonly string[]): ApprovalVerdict {
  const itemVerdicts = request.items.map((item) => ({
    itemId: item.id,
    approved: approved.includes(item.id),
  }))
  const count = approved.length
  const decision =
    count === request.items.length ? 'approve_all' : count === 0 ? 'deny_all' : 'partial'
  return { requestId: request.id, decision, itemVerdicts, source: 'user' }
}

export const summaryOf = (stats: number) => ({
  artifactIds: [],
  sources: [],
  assumptions: [],
  couldNotDo: [],
  stats: {
    steps: stats,
    toolCalls: 0,
    repairs: 0,
    promptTokens: 0,
    evalTokens: 0,
    durationMs: 1,
  },
})
