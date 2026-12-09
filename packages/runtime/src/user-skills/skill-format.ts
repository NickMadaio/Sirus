import { join } from 'node:path'
import { z } from 'zod'

/** The file every skill folder holds. */
export const SKILL_FILE = 'SKILL.md'
/** The global folder, under the user's home: `<home>/SIRUS/Skills`. */
export const GLOBAL_SKILLS_PATH: readonly string[] = ['SIRUS', 'Skills']
/** A project's own skills: `<projectFolder>/.sirus/skills`. */
export const PROJECT_SKILLS_PATH: readonly string[] = ['.sirus', 'skills']

export const MAX_SKILLS = 100
export const MAX_SKILL_FILE_BYTES = 64 * 1024
export const SKILL_NAME_MAX = 64
export const SKILL_DESCRIPTION_MAX = 1024

export const globalSkillsDir = (home: string): string => join(home, ...GLOBAL_SKILLS_PATH)
export const projectSkillsDir = (folder: string): string => join(folder, ...PROJECT_SKILLS_PATH)

/** Lowercase letters, digits and hyphens; it is also what `/name` and `use_skill` match. */
export const SkillNameSchema = z
  .string()
  .min(1, { error: 'name is required' })
  .max(SKILL_NAME_MAX, { error: `name must be at most ${String(SKILL_NAME_MAX)} characters` })
  .regex(/^[a-z0-9][a-z0-9-]*$/, {
    error:
      'name may use only lowercase letters, digits and hyphens, and must not start with a hyphen',
  })

export const SkillDescriptionSchema = z
  .string()
  .trim()
  .min(1, { error: 'description is required' })
  .max(SKILL_DESCRIPTION_MAX, {
    error: `description must be at most ${String(SKILL_DESCRIPTION_MAX)} characters`,
  })

/** What SKILL.md's frontmatter must hold. Other keys are allowed and ignored. */
export const SkillFrontmatterSchema = z.object({
  name: SkillNameSchema,
  description: SkillDescriptionSchema,
  when_to_use: z.string().trim().max(SKILL_DESCRIPTION_MAX).optional(),
})

export type SkillSource = 'global' | 'project'

/** A skill that loaded: its text is held until the next rescan. */
export interface LoadedSkill {
  readonly valid: true
  readonly name: string
  readonly description: string
  readonly whenToUse: string | undefined
  readonly body: string
  readonly source: SkillSource
  /** The folder as the user sees it. */
  readonly folder: string
  /** The folder with every link resolved: what file reads are held inside. */
  readonly realFolder: string
}

/** A folder that looked like a skill but could not be used, and why. */
export interface BrokenSkill {
  readonly valid: false
  readonly name: string
  readonly source: SkillSource
  readonly folder: string
  readonly problems: readonly string[]
}

export type ScanEntry = LoadedSkill | BrokenSkill
