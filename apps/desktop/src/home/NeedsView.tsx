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
  return state === 'waiting_approval' ? 'Needs your approval' : 'Has a question for you'
}

/** The main-area "Waiting on you" view: one card per session that is blocked on the user. */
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
  return (
    <div class="needs-view">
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
              <span class="needs-card-top">
                <span class="needs-card-title">{session.title}</span>
                <time>{relativeTime(session.updatedAt, now)}</time>
              </span>
              <span class="needs-card-meta">
                <span class="needs-card-project">{projectName(session.projectId)}</span>
                <span class="needs-card-reason">{waitingFor(session.state)}</span>
              </span>
              {session.lastNote !== undefined && session.lastNote !== '' && (
                <span class="needs-card-note">{session.lastNote}</span>
              )}
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}
