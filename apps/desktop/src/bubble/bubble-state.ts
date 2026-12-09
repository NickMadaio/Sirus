import type { SessionSummary } from '@sirus/app-api'
import { chipFor } from '../state/selectors.js'

export type BubbleMode = 'idle' | 'working' | 'needs-you' | 'done'

export interface BubbleView {
  readonly mode: BubbleMode
  /** The latest progress line, shown on hover. */
  readonly line: string
}

const DONE_WINDOW_MS = 10 * 60_000

/** What the orb shows: needs-you beats working beats a recent finish beats idle. */
export function bubbleView(sessions: readonly SessionSummary[], now: number): BubbleView {
  const needs = sessions.find((s) => chipFor(s.state) === 'needs-you')
  if (needs !== undefined)
    return { mode: 'needs-you', line: needs.lastNote ?? 'Waiting for your answer' }
  const working = sessions.find((s) => chipFor(s.state) === 'working')
  if (working !== undefined) return { mode: 'working', line: working.lastNote ?? 'Working' }
  const finished = sessions.find(
    (s) => s.state === 'done' && now - Date.parse(s.updatedAt) < DONE_WINDOW_MS,
  )
  if (finished !== undefined) return { mode: 'done', line: finished.title }
  return { mode: 'idle', line: 'Ready' }
}
