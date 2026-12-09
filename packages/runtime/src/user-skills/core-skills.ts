import { mkdir } from 'node:fs/promises'
import { SirusError, parseContract } from '@sirus/contracts'
import type { ProjectStore } from '../project-store.js'
import { CreateSkillInputSchema, writeNewSkill, type CreateSkillInput } from './skill-create.js'
import { listingOf, type SkillList, type SkillListing } from './skill-listing.js'
import type { SkillProject, SkillStore } from './skill-store.js'

/** The user's skills, as the surfaces see them. */
export interface SirusCoreSkills {
  /**
   * Every skill (and every unusable one with its problems); a project's too when it is named.
   * The global folder is made first, so there is always one to open.
   */
  list(projectId?: string): Promise<SkillList>
  /** Make a new global skill from a short template. Refuses a name that is taken. */
  create(input: CreateSkillInput): Promise<SkillListing>
}

export interface CoreSkillsDeps {
  readonly store: SkillStore
  readonly projects: ProjectStore
}

/** Make the folder (and its parents); a failure is listed as a problem, not thrown. */
async function ensureDir(dir: string): Promise<readonly SkillListing[]> {
  try {
    await mkdir(dir, { recursive: true })
    return []
  } catch {
    return [
      {
        name: 'Skills folder',
        description: '',
        source: 'global',
        folder: dir,
        enabled: false,
        trusted: true,
        problems: ["The skills folder doesn't exist and couldn't be created."],
      },
    ]
  }
}

export function createCoreSkills(deps: CoreSkillsDeps): SirusCoreSkills {
  const { store, projects } = deps
  const projectOf = async (projectId: string | undefined): Promise<SkillProject | undefined> => {
    if (projectId === undefined) return undefined
    const found = (await projects.list()).find((project) => project.id === projectId)
    if (found === undefined) throw new SirusError('validation', `No project "${projectId}".`)
    return { id: found.id, folder: found.folder }
  }
  return {
    async list(projectId) {
      const project = await projectOf(projectId)
      const made = await ensureDir(store.globalDir)
      const skills = listingOf(await store.snapshot(project))
      return { globalDir: store.globalDir, skills: [...made, ...skills] }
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
        trusted: true,
      }
    },
  }
}
