import { randomUUID } from 'node:crypto'
import { lstat, mkdir, rename, rm, writeFile } from 'node:fs/promises'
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

const codeOf = (error: unknown): string =>
  typeof error === 'object' && error !== null && 'code' in error && typeof error.code === 'string'
    ? error.code
    : ''

const IO_MESSAGES: Readonly<Record<string, string>> = {
  EACCES: "SIRUS isn't allowed to write to the skills folder.",
  EPERM: "SIRUS isn't allowed to write to the skills folder.",
  EROFS: 'The skills folder is read-only.',
  ENOSPC: 'The disk is full, so the skill was not saved.',
  EDQUOT: 'The disk quota is used up, so the skill was not saved.',
  ENAMETOOLONG: 'That skill name is too long for this disk.',
  ENOTDIR: 'The skills folder is not a folder.',
}

/** A failure as a message that names the cause without the raw error or any paths. */
function failure(name: string, error: unknown): SirusError {
  const code = codeOf(error)
  if (code === 'EEXIST' || code === 'ENOTEMPTY') {
    return new SirusError('validation', `A skill named "${name}" already exists.`, {
      details: { conflict: true },
    })
  }
  const why = IO_MESSAGES[code] ?? `The skill could not be saved${code === '' ? '' : ` (${code})`}.`
  return new SirusError('internal', why)
}

async function taken(folder: string): Promise<boolean> {
  return lstat(folder).then(
    () => true,
    () => false,
  )
}

/**
 * Make `<globalDir>/<name>/SKILL.md`. The file is written inside a temporary folder next to the
 * final one, which is renamed into place whole, so a skill is never seen half-made and a failure
 * leaves nothing behind. Never replaces anything: a name that is taken is a conflict. The skills
 * folder is made when it is not there.
 */
export async function writeNewSkill(globalDir: string, input: CreateSkillInput): Promise<string> {
  const folder = join(globalDir, input.name)
  const temp = join(globalDir, `.${input.name}.${randomUUID()}.tmp`)
  try {
    await mkdir(globalDir, { recursive: true })
    if (await taken(folder)) throw Object.assign(new Error('taken'), { code: 'EEXIST' })
    await mkdir(temp)
    await writeFile(join(temp, SKILL_FILE), skillTemplate(input), { flag: 'wx' })
    await rename(temp, folder)
  } catch (error) {
    await rm(temp, { recursive: true, force: true }).catch(() => undefined)
    throw failure(input.name, error)
  }
  return folder
}
