import { SirusError, type ToolDefinition } from '@sirus/contracts'
import {
  expandSlash,
  invokedSkillPrompt,
  leadingSlash,
  skillsBlock,
  textForPickedSkill,
} from './skill-prompt.js'
import {
  enabledSkills,
  refusalFor,
  type SkillProject,
  type SkillSnapshot,
  type SkillStore,
} from './skill-store.js'
import { createSkillTools } from './skill-tools.js'

export interface TurnSkills {
  /** The text for the model: the user's message with a leading `/skill-name` taken off. */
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
  /** The turn's project: its `.sirus/skills` are included when it is trusted for skills. */
  readonly project: SkillProject
}

const isKnown = (snapshot: SkillSnapshot, name: string): boolean =>
  snapshot.skills.some((skill) => skill.name === name) ||
  snapshot.broken.some((entry) => entry.name === name) ||
  snapshot.untrusted.some((entry) => entry.name === name)

/** The skill a turn invokes, and the text for the model; a refused skill throws. */
function pick(
  snapshot: SkillSnapshot,
  input: TurnSkillsInput,
): { name: string | undefined; text: string } {
  const skills = enabledSkills(snapshot)
  if (input.userSkill !== undefined) {
    const refusal = refusalFor(snapshot, input.userSkill)
    if (refusal !== undefined) throw new SirusError('validation', refusal)
    return { name: input.userSkill, text: textForPickedSkill(input.text, input.userSkill) }
  }
  const slash = expandSlash(input.text, skills)
  if (slash !== undefined) return { name: slash.name, text: slash.text }
  const lead = leadingSlash(input.text)
  if (lead !== undefined && isKnown(snapshot, lead.name)) {
    const refusal = refusalFor(snapshot, lead.name)
    if (refusal !== undefined) throw new SirusError('validation', refusal)
  }
  return { name: undefined, text: input.text }
}

/**
 * What a turn gets from the user's skills: the tools and prompt text, and the text for the model
 * (a leading `/name` taken off; this is the only place that is done). A skill folder that cannot
 * be read never stops a turn; only a skill the user asked for that is not available is refused,
 * and the message says why.
 */
export async function resolveTurnSkills(
  store: SkillStore,
  input: TurnSkillsInput,
): Promise<TurnSkills> {
  const snapshot = await store.snapshot(input.project)
  const skills = enabledSkills(snapshot)
  const { name, text } = pick(snapshot, input)
  const invoked = name === undefined ? undefined : skills.find((skill) => skill.name === name)
  const block = skillsBlock(skills)
  return {
    text,
    userSkill: name,
    tools: createSkillTools({ skills, snapshot }),
    prompt: [
      ...(block === undefined ? [] : [block]),
      ...(invoked === undefined ? [] : [invokedSkillPrompt(invoked)]),
    ],
  }
}
