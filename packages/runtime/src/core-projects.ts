import { SirusError } from '@sirus/contracts'
import type { SirusCoreProjects } from './core.js'
import {
  GENERAL_PROJECT,
  isCreatedProjectId,
  type ProjectStore,
  type ProjectWithCount,
} from './project-store.js'
import type { SessionStore } from './session-store.js'
import type { CoreEvent } from './turn-types.js'

export interface CoreProjectsDeps {
  readonly store: SessionStore
  readonly projects: ProjectStore
  /** True while the chat has a turn running or starting. */
  readonly busy: (sessionId: string) => boolean
  /** Hold these chats so no turn can start in them; throws a conflict if one is busy. */
  readonly claim: (sessionIds: readonly string[]) => () => void
  readonly emit: (event: CoreEvent) => void
  readonly emitSession: (sessionId: string) => void
}

/** Every project with its chat count; ids that only chats name get their record here. */
export async function listProjectsWithCounts(
  store: SessionStore,
  projects: ProjectStore,
): Promise<readonly ProjectWithCount[]> {
  const counted = await store.listProjects()
  const known = new Set((await projects.list()).map((record) => record.id))
  // A created id without a record is a removed project: its chats count as General's, and it is
  // never given a record. Older names (such as "Inbox") are given one.
  const strayIds = counted.filter((p) => isCreatedProjectId(p.id) && !known.has(p.id))
  for (const { id } of counted) if (!strayIds.some((p) => p.id === id)) await projects.ensure(id)
  const counts = new Map(counted.map((p) => [p.id, p.sessionCount]))
  const strays = strayIds.reduce((sum, p) => sum + p.sessionCount, 0)
  return (await projects.list()).map((record) => ({
    ...record,
    sessionCount: (counts.get(record.id) ?? 0) + (record.id === GENERAL_PROJECT ? strays : 0),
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
  if (known || (!isCreatedProjectId(id) && (await store.list(id)).length > 0)) {
    await projects.ensure(id)
    return
  }
  throw new SirusError('validation', `No project "${id}".`)
}

export function createCoreProjects(deps: CoreProjectsDeps): SirusCoreProjects {
  const { store, projects, claim, emit, emitSession } = deps
  /** Moves each chat on its own, so one failure leaves the others moved. Returns the failures. */
  const moveToGeneral = async (ids: readonly string[]): Promise<number> => {
    const results = await Promise.all(
      ids.map((id) =>
        store.update(id, { projectId: GENERAL_PROJECT }).then(
          () => {
            emitSession(id)
            return true
          },
          () => false,
        ),
      ),
    )
    return results.filter((moved) => !moved).length
  }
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
      const release = claim(chats.map((chat) => chat.id))
      try {
        const failed = await moveToGeneral(chats.map((chat) => chat.id))
        if (failed > 0) {
          throw new SirusError(
            'validation',
            `Could not move ${String(failed)} of ${String(chats.length)} chats to General, so the project was kept. Try again.`,
          )
        }
        await projects.remove(id)
      } finally {
        release()
      }
      emit({ type: 'project.removed', projectId: id })
    },
  }
}
