import { SirusError, type ToolDefinition } from '@sirus/contracts'
import { invokedSkillPrompt, expandSlash, skillsBlock } from './skill-prompt.js'
import { enabledSkills, type SkillSnapshot, type SkillStore } from './skill-store.js'
import { createSkillTools } from './skill-tools.js'

export interface TurnSkills {
  /** The user's message, with a leading `/skill-name` taken off. */
  readonly text: string
  /** The skill's name when one is invoked (by `userSkill` or by `/name`). */
  readonly userSkill: string | undefined
  /** `use_skill` and `read_skill_file`, when there are skills. */
  readonly tools: readonly ToolDefinition[]
  /** The "Skills you can use" block and an invoked skill's text, for the system prompt. */
  readonly prompt: readonly string[]
}

export interface TurnSkillsInput {
  readonly text: string
  readonly userSkill: string | undefined
  /** The turn's project folder: its `.sirus/skills` are included. */
  readonly projectFolder: string
}

const EMPTY: SkillSnapshot = { skills: [], broken: [], disabled: new Set() }

const snapshotOf = (store: SkillStore, folder: string): Promise<SkillSnapshot> =>
  store.snapshot(folder).catch(() => EMPTY)

/**
 * What a turn gets from the user's skills: the tools and prompt text, and the message with a
 * leading `/name` taken off. A skill folder that cannot be read never stops a turn; only an
 * explicit `userSkill` that is not available is refused.
 */
export async function resolveTurnSkills(
  store: SkillStore,
  input: TurnSkillsInput,
): Promise<TurnSkills> {
  const snapshot = await snapshotOf(store, input.projectFolder)
  const skills = enabledSkills(snapshot)
  const slash = input.userSkill === undefined ? expandSlash(input.text, skills) : undefined
  const name = input.userSkill ?? slash?.name
  const invoked = name === undefined ? undefined : skills.find((skill) => skill.name === name)
  if (name !== undefined && invoked === undefined) {
    throw new SirusError('validation', `No skill named "${name}" is available.`)
  }
  const block = skillsBlock(skills)
  return {
    text: slash?.text ?? input.text,
    userSkill: name,
    tools: createSkillTools({ skills, disabled: snapshot.disabled }),
    prompt: [
      ...(block === undefined ? [] : [block]),
      ...(invoked === undefined ? [] : [invokedSkillPrompt(invoked)]),
    ],
  }
}
