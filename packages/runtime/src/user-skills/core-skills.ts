import { SirusError, parseContract } from '@sirus/contracts'
import type { ProjectStore } from '../project-store.js'
import { CreateSkillInputSchema, writeNewSkill, type CreateSkillInput } from './skill-create.js'
import { listingOf, type SkillListing } from './skill-listing.js'
import type { SkillStore } from './skill-store.js'

/** The user's skills, as the surfaces see them. */
export interface SirusCoreSkills {
  /** Every skill (and every unusable one with its problems); a project's too when it is named. */
  list(projectId?: string): Promise<readonly SkillListing[]>
  /** Make a new global skill from a short template. Refuses a name that is taken. */
  create(input: CreateSkillInput): Promise<SkillListing>
}

export interface CoreSkillsDeps {
  readonly store: SkillStore
  readonly projects: ProjectStore
}

export function createCoreSkills(deps: CoreSkillsDeps): SirusCoreSkills {
  const { store, projects } = deps
  const folderOf = async (projectId: string | undefined): Promise<string | undefined> => {
    if (projectId === undefined) return undefined
    const found = (await projects.list()).find((project) => project.id === projectId)
    if (found === undefined) throw new SirusError('validation', `No project "${projectId}".`)
    return found.folder
  }
  return {
    async list(projectId) {
      return listingOf(await store.snapshot(await folderOf(projectId)))
    },
    async create(rawInput) {
      const input = parseContract(CreateSkillInputSchema, rawInput, 'new skill')
      const folder = await writeNewSkill(store.globalDir, input)
      store.invalidate()
      const { disabled } = await store.snapshot()
      return {
        name: input.name,
        description: input.description,
        source: 'global',
        folder,
        enabled: !disabled.has(input.name),
      }
    },
  }
}
