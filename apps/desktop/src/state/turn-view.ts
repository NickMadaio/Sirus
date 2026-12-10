import type {
  ApprovalRequest,
  Artifact,
  PermissionMode,
  Plan,
  RouteRecord,
  Question,
  Source,
  TurnEnding,
  TurnState,
  TurnStats,
} from '@sirus/contracts'

export type ToolStatus = 'running' | 'ok' | 'error' | 'denied' | 'cancelled'

export interface ToolCardView {
  readonly kind: 'tool'
  readonly callId: string
  readonly name: string
  readonly label: string
  readonly args: Readonly<Record<string, unknown>>
  readonly reason?: string
  readonly stepId?: string
  readonly status: ToolStatus
  readonly summary?: string
  /** Paths a search found, shown as a list in the card body. */
  readonly paths?: readonly string[]
  /** Which source answered a search (`tavily`, `browser`), for a small badge. */
  readonly source?: string
  readonly durationMs?: number
  readonly errorMessage?: string
  readonly untrusted?: boolean
}

export interface NoteView {
  readonly kind: 'note'
  readonly seq: number
  readonly text: string
  readonly stepId?: string
  /** The line saying how the turn was routed: drawn quieter than the other notes. */
  readonly routing?: true
}

export interface SubtaskView {
  readonly kind: 'subtask'
  readonly subtaskId: string
  readonly title: string
  readonly model: string
  readonly state: 'running' | 'done' | 'failed' | 'cancelled'
  readonly summary?: string
}

export interface ArtifactView {
  readonly kind: 'artifact'
  readonly artifact: Artifact
}

export type TimelineItem = ToolCardView | NoteView | SubtaskView | ArtifactView

export type PendingAsk =
  | { readonly kind: 'approval'; readonly request: ApprovalRequest }
  | { readonly kind: 'question'; readonly question: Question }

export interface TurnErrorView {
  readonly code: string
  readonly message: string
  readonly recoverable: boolean
}

/** Everything a surface draws for one turn. Built only by `reduceTurn`. */
export interface TurnView {
  readonly turnId: string
  /** Seq of the last event applied; later duplicates are ignored. */
  readonly seq: number
  readonly prompt: string
  /** The user skill the turn followed (from `turn.started`), if any. */
  readonly userSkill?: string | undefined
  readonly mode: 'chat' | 'work'
  /** How much the turn asked first (from `turn.started`). */
  readonly permissionMode?: PermissionMode | undefined
  readonly model: string
  /** How the turn was routed (from the routing note), for the chip at the top. */
  readonly route?: RouteRecord | undefined
  readonly startedAt: string
  readonly state: TurnState
  readonly plan: Plan | null
  readonly activeStepId: string | null
  readonly timeline: readonly TimelineItem[]
  readonly pending: PendingAsk | null
  /**
   * The reply as it is being written (from `answer.delta`), empty when nothing is streaming.
   * Show it in the answer's place until `answer` arrives; it is not the answer.
   */
  readonly draft: string
  /** The final summary: the answer text. */
  readonly answer: string | null
  readonly sources: readonly Source[]
  readonly assumptions: readonly string[]
  readonly couldNotDo: readonly string[]
  readonly ending: TurnEnding | null
  readonly stats: TurnStats | null
  readonly error: TurnErrorView | null
}

const TERMINAL = new Set<TurnState>(['done', 'failed', 'cancelled'])

export function isTerminal(view: TurnView): boolean {
  return TERMINAL.has(view.state)
}

export function isRunning(view: TurnView): boolean {
  return !isTerminal(view)
}
