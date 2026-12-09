import type { Transport } from '@modelcontextprotocol/client'
import type { TurnEvent } from '@sirus/contracts'

export type Obj = Readonly<Record<string, unknown>>

export interface CardItem {
  readonly id: string
  readonly label: string
  readonly detail?: string
  readonly risk?: string
  /** Floor categories this item hits (spend, outgoing, self_code, permission). */
  readonly floors?: readonly string[]
}

/** What the caller must put in front of its user. */
export interface PendingCard {
  readonly kind: 'approval' | 'question'
  readonly askId?: string | undefined
  readonly title?: string | undefined
  readonly summary?: string | undefined
  readonly prompt?: string | undefined
  readonly items: readonly CardItem[]
  readonly choices?: readonly { readonly id: string; readonly label: string }[] | undefined
}

/** The user's answer: everything, nothing, exactly some items, a choice, or their own words. */
export type CardAnswer =
  | { readonly decision: 'approve_all' | 'deny_all' }
  | { readonly itemIds: readonly string[] }
  | { readonly text: string }
  | { readonly choice: string }

export type ApprovalHandler = (card: PendingCard) => Promise<CardAnswer> | CardAnswer

export interface TaskInput {
  readonly prompt: string
  readonly skill?: 'auto' | 'chat' | 'code' | 'research'
  readonly model?: string
  readonly numCtx?: number
  readonly projectId?: string
  /** Default `blocking`, or `tasks` when the connection declared the tasks extension. */
  readonly mode?: 'blocking' | 'poll' | 'tasks'
}

export interface TaskOutcome {
  readonly taskId: string
  readonly state: string
  readonly sessionId?: string
  readonly result?: unknown
  readonly error?: unknown
  readonly view: Obj
}

export interface SessionPage {
  readonly session: Obj
  readonly events: readonly TurnEvent[]
  readonly nextSeq: number
  readonly total: number
  readonly truncated: boolean
}

export interface ConnectOptions {
  /** How to start the server. Default: this package's `dist/bin.js` under the current Node. */
  readonly command?: string
  readonly args?: readonly string[]
  readonly env?: Readonly<Record<string, string>>
  /** Use an existing transport instead of spawning (tests). */
  readonly transport?: Transport
  /** Declare `io.modelcontextprotocol/tasks`, so `mode: 'tasks'` works. */
  readonly tasksExtension?: boolean
  readonly onApproval: ApprovalHandler
  readonly onProgress?: (line: string) => void
}

export interface SirusConnection {
  /** Run a task to the end: progress, approvals through `onApproval`, then the outcome. */
  runTask(input: TaskInput): Promise<TaskOutcome>
  /** Start a task and return at once; follow it with `status`. */
  startTask(input: Omit<TaskInput, 'mode'>): Promise<Obj>
  status(taskId: string, waitMs?: number): Promise<Obj>
  cancel(taskId: string): Promise<Obj>
  steer(taskId: string, text: string): Promise<void>
  listProjects(): Promise<readonly Obj[]>
  listSessions(projectId?: string): Promise<readonly Obj[]>
  /** Every event of a session, following the pages. */
  getSession(sessionId: string): Promise<{ session: Obj; events: readonly TurnEvent[] }>
  /** One page; to follow a live turn pass the `nextSeq` of the last page. */
  getSessionPage(sessionId: string, sinceSeq?: number): Promise<SessionPage>
  models(): Promise<Obj>
  close(): Promise<void>
}
