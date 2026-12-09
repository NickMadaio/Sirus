import type { ProjectSummary, SessionSummary } from '@sirus/app-api'
import { relativeTime } from '../state/selectors.js'
import { BellIcon } from '../ui/icons.js'

interface Props {
  readonly sessions: readonly SessionSummary[]
  readonly projects: readonly ProjectSummary[]
  readonly now: number
  readonly onOpen: (id: string) => void
}

/** What a waiting session is blocked on, in the user's words. */
export function waitingFor(state: SessionSummary['state']): string {
  return state === 'waiting_approval' ? 'Waiting for approval' : 'Has a question'
}

/** "1 chat is waiting." / "3 chats are waiting." */
export function needsHeadline(count: number): string {
  return count === 1 ? '1 chat is waiting.' : `${String(count)} chats are waiting.`
}

/** The main-area "Waiting on you" view: an eyebrow, a count, one row per blocked session. */
export function NeedsView({ sessions, projects, now, onOpen }: Props) {
  if (sessions.length === 0) {
    return (
      <div class="needs-view needs-empty">
        <BellIcon size={22} />
        <p>Nothing is waiting on you.</p>
      </div>
    )
  }
  const projectName = (id: string): string => projects.find((p) => p.id === id)?.name ?? ''
  const meta = (session: SessionSummary): string => {
    const project = projectName(session.projectId)
    const reason = waitingFor(session.state)
    return project === '' ? reason : `${reason} · ${project}`
  }
  return (
    <div class="needs-view">
      <div class="needs-head">
        <p class="eyebrow eyebrow-accent">Needs you</p>
        <h2 class="needs-headline">{needsHeadline(sessions.length)}</h2>
      </div>
      <ul class="needs-list" aria-label="Waiting on you">
        {sessions.map((session) => (
          <li key={session.id}>
            <button
              type="button"
              class="needs-card"
              onClick={() => {
                onOpen(session.id)
              }}
            >
              <span class="needs-dot" aria-hidden="true" />
              <span class="needs-card-body">
                <span class="needs-card-title">{session.title}</span>
                <span class="needs-card-meta">{meta(session)}</span>
              </span>
              <time>{relativeTime(session.updatedAt, now)}</time>
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}
