import type { SessionSummary } from '@sirus/app-api'
import { relativeTime } from '../state/selectors.js'

const newer = (a: SessionSummary, b: SessionSummary): boolean =>
  Date.parse(a.updatedAt) > Date.parse(b.updatedAt)

/** The session touched most recently, or null when there are none. */
export function mostRecentSession(sessions: readonly SessionSummary[]): SessionSummary | null {
  return sessions.reduce<SessionSummary | null>(
    (best, session) => (best === null || newer(session, best) ? session : best),
    null,
  )
}

/** The newest chat in one project, or null. */
export function latestSessionOf(
  sessions: readonly SessionSummary[],
  projectId: string,
): SessionSummary | null {
  return mostRecentSession(sessions.filter((session) => session.projectId === projectId))
}

const MAX_TITLE = 36

/** `"Fix the drag handler" · 2h`: what the resume ghost says. */
export function resumeLabel(session: SessionSummary, now: number): string {
  const title = session.title.trim() === '' ? 'New chat' : session.title.trim()
  const short = title.length > MAX_TITLE ? `${title.slice(0, MAX_TITLE - 1)}…` : title
  return `“${short}” · ${relativeTime(session.updatedAt, now).replace(' ', '')}`
}
