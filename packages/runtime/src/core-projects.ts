import { SirusError } from '@sirus/contracts'
import type { ActiveTurns } from './active-turns.js'
import type { SirusCoreProjects } from './core.js'
import { GENERAL_PROJECT, type ProjectStore, type ProjectWithCount } from './project-store.js'
import type { SessionStore } from './session-store.js'
import type { CoreEvent } from './turn-types.js'

export interface CoreProjectsDeps {
  readonly store: SessionStore
  readonly projects: ProjectStore
  readonly active: ActiveTurns
  readonly emit: (event: CoreEvent) => void
  readonly emitSession: (sessionId: string) => void
}

const conflict = (message: string): SirusError =>
  new SirusError('validation', message, { details: { conflict: true } })

/** Every project with its chat count; ids that only chats name get their record here. */
export async function listProjectsWithCounts(
  store: SessionStore,
  projects: ProjectStore,
): Promise<readonly ProjectWithCount[]> {
  const counts = new Map((await store.listProjects()).map((p) => [p.id, p.sessionCount]))
  for (const id of counts.keys()) await projects.ensure(id)
  return (await projects.list()).map((record) => ({
    ...record,
    sessionCount: counts.get(record.id) ?? 0,
  }))
}

/**
 * A project id a chat may be put in: one with a record, or one chats already use (those are
 * given a record). Anything else is refused, so a typo does not make a project.
 */
export async function requireProject(
  store: SessionStore,
  projects: ProjectStore,
  id: string,
): Promise<void> {
  const known = (await projects.list()).some((record) => record.id === id)
  if (known || (await store.list(id)).length > 0) {
    await projects.ensure(id)
    return
  }
  throw new SirusError('validation', `No project "${id}".`)
}

export function createCoreProjects(deps: CoreProjectsDeps): SirusCoreProjects {
  const { store, projects, active, emit, emitSession } = deps
  const withCount = async (id: string): Promise<ProjectWithCount> => {
    const found = (await listProjectsWithCounts(store, projects)).find((p) => p.id === id)
    if (found === undefined) throw new SirusError('validation', `No project "${id}".`)
    return found
  }
  return {
    list: () => listProjectsWithCounts(store, projects),
    async create(input) {
      const made = await withCount((await projects.create(input)).id)
      emit({ type: 'project', project: made })
      return made
    },
    async rename(id, name) {
      await projects.rename(id, name)
      const renamed = await withCount(id)
      emit({ type: 'project', project: renamed })
      return renamed
    },
    async remove(id) {
      if (id === GENERAL_PROJECT) throw new SirusError('validation', 'General cannot be removed.')
      await requireProject(store, projects, id)
      const chats = await store.list(id)
      if (chats.some((chat) => active.bySession(chat.id) !== undefined)) {
        throw conflict('A chat in this project is still running. Stop it first, then remove it.')
      }
      await projects.remove(id)
      for (const chat of chats) {
        await store.update(chat.id, { projectId: GENERAL_PROJECT })
        emitSession(chat.id)
      }
      emit({ type: 'project.removed', projectId: id })
    },
  }
}
