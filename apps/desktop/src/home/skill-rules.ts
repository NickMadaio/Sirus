import type { SkillInfo } from '@sirus/app-api'
import { abbreviateHome } from './project-paths.js'

export const SKILL_NAME_MAX = 64
const NAME_PATTERN = /^[a-z0-9][a-z0-9-]*$/
const SLASH_NAME = /^\/([a-z0-9-]*)$/

/** The default place for skills, shown until the core says where they live. */
export const DEFAULT_SKILLS_DIR = '~/SIRUS/Skills'

/** Pure: why a new skill's name cannot be used, or null. Same rule as the core's. */
export function skillNameProblem(name: string): string | null {
  if (name === '') return 'Give the skill a name.'
  if (name.length > SKILL_NAME_MAX) return `Use at most ${String(SKILL_NAME_MAX)} characters.`
  if (!NAME_PATTERN.test(name)) {
    return 'Use lowercase letters, digits and hyphens, starting with a letter or digit.'
  }
  return null
}

/** Pure: the skills a chat may use: on, trusted, and without problems. */
export function usableSkills(skills: readonly SkillInfo[]): readonly SkillInfo[] {
  return skills.filter((skill) => skill.enabled && skill.trusted && skill.problems === undefined)
}

/** Pure: the name being typed after a leading `/`, or null when the text is anything else. */
export function slashQuery(text: string): string | null {
  return SLASH_NAME.exec(text)?.[1] ?? null
}

/** Pure: skills whose name starts with what was typed. */
export function matchSkills(skills: readonly SkillInfo[], query: string): readonly SkillInfo[] {
  return skills.filter((skill) => skill.name.startsWith(query))
}

/** Pure: the next row for an arrow key, wrapping at both ends. */
export function stepActive(key: 'ArrowUp' | 'ArrowDown', index: number, count: number): number {
  if (count === 0) return 0
  return key === 'ArrowDown' ? (index + 1) % count : (index - 1 + count) % count
}

/** The folder text shown to people: ~ for home, and the default when the core has not said. */
export function skillsDirLabel(globalDir: string | null): string {
  return globalDir === null || globalDir === '' ? DEFAULT_SKILLS_DIR : abbreviateHome(globalDir)
}
