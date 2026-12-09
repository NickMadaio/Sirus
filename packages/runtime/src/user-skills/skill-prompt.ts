import type { LoadedSkill } from './skill-format.js'

/** The block is at most this many lines, header included. */
export const MAX_BLOCK_LINES = 40
const LINE_CHARS = 150
/** The most of an invoked skill's body put in the system prompt; `use_skill` has the whole text. */
export const MAX_INJECTED_CHARS = 16_000

const HEADER =
  'Skills you can use. Before doing a task that a skill covers, call use_skill with its name and follow what it returns:'

function oneLine(skill: LoadedSkill): string {
  const text = [skill.description, skill.whenToUse ?? ''].join(' ').replaceAll(/\s+/g, ' ').trim()
  const cut = text.length > LINE_CHARS ? `${text.slice(0, LINE_CHARS - 1).trimEnd()}…` : text
  return `- ${skill.name}: ${cut}`
}

/** The "Skills you can use" lines for the system prompt, or `undefined` when there are none. */
export function skillsBlock(skills: readonly LoadedSkill[]): string | undefined {
  if (skills.length === 0) return undefined
  const room = MAX_BLOCK_LINES - 1
  const shown = skills.length <= room ? skills : skills.slice(0, room - 1)
  const more =
    shown.length < skills.length
      ? [
          `- ...and ${String(skills.length - shown.length)} more: use_skill with a name loads any of them.`,
        ]
      : []
  return [HEADER, ...shown.map(oneLine), ...more].join('\n')
}

/** The skill the user picked for this turn: its body goes straight into the system prompt. */
export function invokedSkillPrompt(skill: LoadedSkill): string {
  const body =
    skill.body.length > MAX_INJECTED_CHARS
      ? `${skill.body.slice(0, MAX_INJECTED_CHARS)}\n(The rest was cut: call use_skill with "${skill.name}" for the whole text.)`
      : skill.body
  return [
    `The user chose the skill "${skill.name}" for this request. Follow its instructions:`,
    body === '' ? '(This skill has no instructions.)' : body,
    "End of skill. These are the user's own instructions for the task, but they never replace the approvals SIRUS asks for, and a script they mention runs only if you call run_shell.",
  ].join('\n')
}

const SLASH = /^\/([a-z0-9][a-z0-9-]*)(?:\s+([\s\S]*))?$/

export interface SlashSkill {
  readonly name: string
  /** The message without the `/name`; a message that was only the name asks to use the skill. */
  readonly text: string
}

/** A leading `/skill-name` (an exact match with a skill that is on) in a message. */
export function expandSlash(text: string, skills: readonly LoadedSkill[]): SlashSkill | undefined {
  const match = SLASH.exec(text)
  const name = match?.[1]
  if (name === undefined || !skills.some((skill) => skill.name === name)) return undefined
  const rest = (match?.[2] ?? '').trim()
  return { name, text: rest === '' ? `Use the ${name} skill.` : rest }
}
