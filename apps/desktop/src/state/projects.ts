import { AppApiError, type ProjectSummary, type SessionSummary } from '@sirus/app-api'

/** The project every chat without a folder of its own belongs to. */
export const GENERAL_PROJECT_ID = 'general'

/** A project made or renamed: replaced in place when known, added at the end when new. */
export function upsertProject(
  list: readonly ProjectSummary[],
  next: ProjectSummary,
): readonly ProjectSummary[] {
  return list.some((project) => project.id === next.id)
    ? list.map((project) => (project.id === next.id ? next : project))
    : [...list, next]
}

export function dropProject(
  list: readonly ProjectSummary[],
  id: string,
): readonly ProjectSummary[] {
  return list.filter((project) => project.id !== id)
}

/** A removed project's chats move to General. Chats of other projects keep their object. */
export function rehomeSessions(
  sessions: readonly SessionSummary[],
  removedId: string,
): readonly SessionSummary[] {
  return sessions.map((session) =>
    session.projectId === removedId ? { ...session, projectId: GENERAL_PROJECT_ID } : session,
  )
}

/** General first, then the rest in the order they came. */
export function orderProjects(list: readonly ProjectSummary[]): readonly ProjectSummary[] {
  return [
    ...list.filter((project) => project.kind === 'general'),
    ...list.filter((project) => project.kind !== 'general'),
  ]
}

/** What the person sees when a project call fails. */
export function projectErrorMessage(error: unknown): string {
  if (error instanceof AppApiError) {
    if (error.status === 409) return 'A chat in this project is still running.'
    if (error.status === 404) return 'That project is no longer there.'
    if (error.status === 422 && error.message.trim() !== '') return error.message
    return 'Something went wrong. Try again.'
  }
  return 'Could not reach SIRUS. Try again.'
}

export type ProjectResult =
  | { readonly ok: true; readonly project?: ProjectSummary }
  | { readonly ok: false; readonly message: string }
