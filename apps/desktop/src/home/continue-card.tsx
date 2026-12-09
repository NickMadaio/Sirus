import type { SessionSummary } from '@sirus/app-api'
import { ArrowUpIcon } from '../ui/icons.js'
import { toPlainText } from './plain-text.js'

/** The session touched most recently, or null when there are none. */
export function mostRecentSession(sessions: readonly SessionSummary[]): SessionSummary | null {
  return sessions.reduce<SessionSummary | null>(
    (best, session) =>
      best === null || Date.parse(session.updatedAt) > Date.parse(best.updatedAt) ? session : best,
    null,
  )
}

interface Props {
  readonly session: SessionSummary | null
  readonly onOpen: (id: string) => void
}

/** "Continue the conversation": a one-line door back into the latest chat. */
export function ContinueCard({ session, onOpen }: Props) {
  if (session === null) return null
  const snippet =
    session.lastNote !== undefined && toPlainText(session.lastNote) !== ''
      ? toPlainText(session.lastNote)
      : session.title
  return (
    <button
      type="button"
      class="continue-card"
      onClick={() => {
        onOpen(session.id)
      }}
    >
      <span class="continue-icon" aria-hidden="true">
        <ArrowUpIcon size={14} />
      </span>
      <span class="continue-text">
        <span class="continue-title">Continue the conversation</span>
        <span class="continue-snippet">{snippet}</span>
      </span>
    </button>
  )
}
