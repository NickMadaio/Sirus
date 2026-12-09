import type { SkillInfo } from '@sirus/app-api'
import { abbreviateHome } from './project-paths.js'

export const SKILL_NAME_MAX = 64
const NAME_PATTERN = /^[a-z0-9][a-z0-9-]*$/
const SLASH_NAME = /^\/([a-z0-9-]*)$/
const SLASH_MESSAGE = /^\/([a-z0-9][a-z0-9-]*)(?:\s+([\s\S]*))?$/

/** The default place for skills, shown when no listed skill says where they live. */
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

/** Pure: the skills a chat may use: on, and without problems. */
export function usableSkills(skills: readonly SkillInfo[]): readonly SkillInfo[] {
  return skills.filter((skill) => skill.enabled && skill.problems === undefined)
}

/** Pure: the name being typed after a leading `/`, or null when the text is anything else. */
export function slashQuery(text: string): string | null {
  return SLASH_NAME.exec(text)?.[1] ?? null
}

/** Pure: skills whose name starts with what was typed. */
export function matchSkills(skills: readonly SkillInfo[], query: string): readonly SkillInfo[] {
  return skills.filter((skill) => skill.name.startsWith(query))
}

export interface SlashSend {
  readonly text: string
  readonly userSkill?: string
}

/**
 * Pure: `/name more words` for a skill that can be used becomes the skill plus the words, so the
 * thread can show which skill was used. Anything else is sent as typed.
 */
export function readSlash(text: string, skills: readonly SkillInfo[]): SlashSend {
  const match = SLASH_MESSAGE.exec(text.trim())
  const name = match?.[1]
  if (name === undefined || !skills.some((skill) => skill.name === name)) return { text }
  const rest = (match?.[2] ?? '').trim()
  return { text: rest === '' ? `Use the ${name} skill.` : rest, userSkill: name }
}

/** Pure: the next row for an arrow key, wrapping at both ends. */
export function stepActive(key: 'ArrowUp' | 'ArrowDown', index: number, count: number): number {
  if (count === 0) return 0
  return key === 'ArrowDown' ? (index + 1) % count : (index - 1 + count) % count
}

/** Pure: the folder that holds the user's own skills, written with ~, as far as the list says. */
export function skillsDirOf(skills: readonly SkillInfo[]): string | null {
  const own = skills.find((skill) => skill.source === 'global')
  if (own === undefined) return null
  const cut = Math.max(own.folder.lastIndexOf('/'), own.folder.lastIndexOf('\\'))
  return cut <= 0 ? null : own.folder.slice(0, cut)
}

/** The folder text shown to people: ~ for home, and the default when nothing says. */
export function skillsDirLabel(skills: readonly SkillInfo[]): string {
  const dir = skillsDirOf(skills)
  return dir === null ? DEFAULT_SKILLS_DIR : abbreviateHome(dir)
}
