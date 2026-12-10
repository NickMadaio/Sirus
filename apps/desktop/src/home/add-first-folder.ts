import type { CreateProjectBody } from '@sirus/app-api'
import type { ProjectResult } from '../state/projects.js'
import { bridge } from '../ui/bridge.js'

/**
 * What the first star does when clicked: the native folder chooser, then a project from the
 * folder. Absent where there is no chooser (a browser), so the star is only a label there.
 */
export function folderAdder(
  create: (body: CreateProjectBody) => Promise<ProjectResult>,
  onCreated: (projectId: string) => void,
): (() => void) | undefined {
  const pick = bridge().pickFolder
  if (pick === undefined) return undefined
  return () => {
    void pick()
      .then(async (folder) => {
        if (folder === null) return
        const result = await create({ mode: 'select', folder })
        if (result.ok && result.project !== undefined) onCreated(result.project.id)
      })
      .catch(() => undefined)
  }
}
