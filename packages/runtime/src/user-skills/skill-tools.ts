import { z } from 'zod'
import { defineTool, toolError, toolOk, type ToolDefinition } from '@sirus/contracts'
import type { LoadedSkill } from './skill-format.js'
import { refusalFor, type SkillSnapshot } from './skill-store.js'
import { listSkillFiles, readSkillFile } from './skill-files.js'

const MAX_NAMES_SHOWN = 30

export interface SkillToolsInput {
  /** The skills the model may use this turn (enabled ones). */
  readonly skills: readonly LoadedSkill[]
  /** Everything found, to say why a skill that is not usable is not. */
  readonly snapshot: SkillSnapshot
}

type Found =
  | { readonly skill: LoadedSkill; readonly message?: undefined }
  | { readonly skill?: undefined; readonly message: string }

function find(input: SkillToolsInput, name: string): Found {
  const skill = input.skills.find((candidate) => candidate.name === name)
  if (skill !== undefined) return { skill }
  const refusal = refusalFor(input.snapshot, name) ?? `No skill named ${name}.`
  if (!refusal.startsWith('No skill named')) return { message: refusal }
  const names = input.skills.slice(0, MAX_NAMES_SHOWN).map((entry) => entry.name)
  const known = names.length === 0 ? 'There are no skills.' : `Skills: ${names.join(', ')}.`
  return { message: `${refusal} ${known}` }
}

const NameInput = z.strictObject({ name: z.string().min(1).describe('The skill name') })

const USE_SKILL_NOTE =
  'Scripts here are never run for you. To run one, use run_shell: SIRUS asks the user first, as for any command.'

function createUseSkillTool(input: SkillToolsInput): ToolDefinition {
  return defineTool({
    name: 'use_skill',
    description:
      "Load a skill's instructions by name, plus the list of its other files. Call it before a task a skill covers, then follow what it says.",
    inputSchema: NameInput,
    tier: 'auto',
    sideEffects: 'none',
    async run({ name }) {
      const found = find(input, name)
      if (found.skill === undefined) return toolError('validation', found.message)
      const { skill } = found
      const files = await listSkillFiles(skill.realFolder)
      const listing =
        files.length === 0
          ? 'This skill has no other files.'
          : `Other files (open one with read_skill_file):\n${files.map((file) => `- ${file}`).join('\n')}`
      const text = [
        `Skill: ${skill.name}`,
        `Folder: ${skill.folder}`,
        '',
        skill.body === '' ? '(This skill has no instructions.)' : skill.body,
        '',
        listing,
        USE_SKILL_NOTE,
      ].join('\n')
      return toolOk(text, { untrusted: true })
    },
  })
}

const FileInput = z.strictObject({
  name: z.string().min(1).describe('The skill name'),
  path: z.string().min(1).describe("A file path relative to the skill's folder"),
})

function createReadSkillFileTool(input: SkillToolsInput): ToolDefinition {
  return defineTool({
    name: 'read_skill_file',
    description: "Read a text file that is inside one skill's folder (a reference or a template).",
    inputSchema: FileInput,
    tier: 'auto',
    sideEffects: 'none',
    async run({ name, path }) {
      const found = find(input, name)
      if (found.skill === undefined) return toolError('validation', found.message)
      const read = await readSkillFile(found.skill.realFolder, path)
      if (!read.ok) return toolError('validation', read.message)
      return toolOk(read.text, { untrusted: true })
    },
  })
}

/** The two read-only tools that open skills. Offered only when there are skills. */
export function createSkillTools(input: SkillToolsInput): readonly ToolDefinition[] {
  if (input.skills.length === 0) return []
  return [createUseSkillTool(input), createReadSkillFileTool(input)]
}
