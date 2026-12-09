import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import { SirusError } from '@sirus/contracts'
import { SKILL_FILE, SkillDescriptionSchema, SkillNameSchema } from './skill-format.js'

export const CreateSkillInputSchema = z.strictObject({
  name: SkillNameSchema,
  description: SkillDescriptionSchema.refine((text) => !/[\r\n]/.test(text), {
    error: 'description must be one line',
  }),
})
export type CreateSkillInput = z.infer<typeof CreateSkillInputSchema>

/** The SKILL.md a new skill starts from: frontmatter and a "## Steps" stub. */
export function skillTemplate(input: CreateSkillInput): string {
  return [
    '---',
    `name: ${input.name}`,
    `description: ${JSON.stringify(input.description)}`,
    '---',
    '',
    `# ${input.name}`,
    '',
    '## Steps',
    '',
    '1. Replace this with the first step.',
    '2. Add more steps as needed.',
    '',
  ].join('\n')
}

const exists = (error: unknown): boolean =>
  typeof error === 'object' && error !== null && 'code' in error && error.code === 'EEXIST'

/**
 * Make `<globalDir>/<name>/SKILL.md`. Never replaces anything: a name that is taken is a
 * conflict. The skills folder is made when it is not there.
 */
export async function writeNewSkill(globalDir: string, input: CreateSkillInput): Promise<string> {
  const folder = join(globalDir, input.name)
  await mkdir(globalDir, { recursive: true })
  try {
    await mkdir(folder)
    await writeFile(join(folder, SKILL_FILE), skillTemplate(input), { flag: 'wx' })
  } catch (error) {
    if (exists(error)) {
      throw new SirusError('validation', `A skill named "${input.name}" already exists.`, {
        details: { conflict: true },
      })
    }
    throw error
  }
  return folder
}
