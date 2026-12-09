import type { SessionState } from '@sirus/app-api'

/** The slice of a session the rules need. */
export interface SessionBrief {
  readonly id: string
  readonly title: string
  readonly state: SessionState
}

/** The last state seen for each chat. Empty means nothing has been learned yet. */
export type NotifyMemory = ReadonlyMap<string, SessionState>

export const emptyMemory: NotifyMemory = new Map()

export type NotifyState = 'waiting_approval' | 'waiting_input' | 'done' | 'failed'

const NOTIFY_STATES: ReadonlySet<SessionState> = new Set<SessionState>([
  'waiting_approval',
  'waiting_input',
  'done',
  'failed',
])

export interface Notice {
  readonly sessionId: string
  readonly state: NotifyState
  readonly title: string
  readonly body: string
}

const isNotifyState = (state: SessionState): state is NotifyState => NOTIFY_STATES.has(state)

const BODY: Readonly<Record<NotifyState, (name: string) => string>> = {
  waiting_approval: (name) => `${name} needs your OK.`,
  waiting_input: (name) => `${name} has a question for you.`,
  done: (name) => `${name} is done.`,
  failed: (name) => `${name} did not finish.`,
}

export function noticeFor(session: SessionBrief, state: NotifyState): Notice {
  const name = session.title.trim() === '' ? 'Your chat' : session.title.trim()
  return { sessionId: session.id, state, title: 'SIRUS', body: BODY[state](name) }
}

/**
 * Which chats just entered a state worth a notification. A chat is announced once per change of
 * state: the same state reported again (a rename, a reconnect) says nothing. The first call only
 * learns where things stand, so opening the app never notifies about old chats.
 */
export function planNotices(
  memory: NotifyMemory,
  sessions: readonly SessionBrief[],
): { readonly memory: NotifyMemory; readonly notices: readonly Notice[] } {
  const learning = memory.size === 0
  const notices = learning
    ? []
    : sessions.flatMap((session) => {
        const changed = memory.get(session.id) !== session.state
        return changed && isNotifyState(session.state) ? [noticeFor(session, session.state)] : []
      })
  return {
    memory: new Map(sessions.map((session) => [session.id, session.state])),
    notices,
  }
}

/** Notifications are on unless the user turned them off. */
export function isNotifyEnabled(
  settings: { readonly notifications?: boolean | undefined } | null,
): boolean {
  return settings?.notifications !== false
}
