import type { SessionSummary } from '@sirus/app-api'

/** What dropping a chat on a project does: nothing, or a move. */
export function dropTarget(
  sessionId: string,
  sessions: readonly SessionSummary[],
  projectId: string,
): { readonly sessionId: string; readonly projectId: string } | null {
  const session = sessions.find((item) => item.id === sessionId)
  if (session === undefined || session.projectId === projectId) return null
  return { sessionId, projectId }
}
