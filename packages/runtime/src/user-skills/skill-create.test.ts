import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { tempDir } from '../testing/harness.js'
import { CreateSkillInputSchema, skillTemplate, writeNewSkill } from './skill-create.js'
import { parseSkillFile } from './skill-parse.js'

describe('creating a skill', () => {
  it('writes a template that parses back to the same name and description', async () => {
    const dir = join(tempDir('new-skill'), 'SIRUS', 'Skills')
    const input = { name: 'weekly-review', description: 'Review: the "week" #1' }
    const folder = await writeNewSkill(dir, input)
    const text = readFileSync(join(folder, 'SKILL.md'), 'utf8')
    expect(text).toContain('## Steps')
    const parsed = parseSkillFile(text)
    expect(parsed.ok && parsed.skill).toMatchObject(input)
  })

  it('never overwrites an existing skill', async () => {
    const dir = tempDir('new-skill-twice')
    await writeNewSkill(dir, { name: 'a', description: 'one' })
    await expect(writeNewSkill(dir, { name: 'a', description: 'two' })).rejects.toMatchObject({
      details: { conflict: true },
    })
    expect(readFileSync(join(dir, 'a', 'SKILL.md'), 'utf8')).toContain('one')
    mkdirSync(join(dir, 'b'))
    await expect(writeNewSkill(dir, { name: 'b', description: 'x' })).rejects.toMatchObject({
      details: { conflict: true },
    })
    expect(existsSync(join(dir, 'b', 'SKILL.md'))).toBe(false)
  })

  it('leaves no temporary folder behind, and the skill appears whole', async () => {
    const dir = tempDir('new-skill-clean')
    await writeNewSkill(dir, { name: 'a', description: 'one' })
    expect(readdirSync(dir)).toEqual(['a'])
  })

  it.runIf(process.getuid?.() !== 0)(
    'cleans up and gives a plain message when the folder cannot be written',
    async () => {
      const dir = tempDir('new-skill-readonly')
      chmodSync(dir, 0o500)
      try {
        const failure = await writeNewSkill(dir, { name: 'a', description: 'one' }).catch(
          (error: unknown) => error,
        )
        expect(failure).toMatchObject({ code: 'internal' })
        const { message } = failure as Error
        expect(message).toMatch(/isn't allowed to write/)
        expect(message).not.toContain(dir)
        expect(message).not.toContain('EACCES')
      } finally {
        chmodSync(dir, 0o700)
      }
      expect(readdirSync(dir)).toEqual([])
    },
  )

  it('names a skills path that is a file, without the raw error', async () => {
    const parent = tempDir('new-skill-file')
    const file = join(parent, 'Skills')
    writeFileSync(file, 'x')
    const failure = await writeNewSkill(file, { name: 'a', description: 'one' }).catch(
      (error: unknown) => error as Error,
    )
    expect(failure).toBeInstanceOf(Error)
    expect((failure as Error).message).not.toContain(parent)
  })

  it('validates the name and description', () => {
    const ok = (name: string, description = 'd'): boolean =>
      CreateSkillInputSchema.safeParse({ name, description }).success
    expect(ok('ok-name-2')).toBe(true)
    expect(ok('Upper')).toBe(false)
    expect(ok('../escape')).toBe(false)
    expect(ok('a/b')).toBe(false)
    expect(ok('-lead')).toBe(false)
    expect(ok('a'.repeat(65))).toBe(false)
    expect(ok('a', '')).toBe(false)
    expect(ok('a', 'two\nlines')).toBe(false)
    expect(ok('a', 'x'.repeat(1025))).toBe(false)
  })

  it('has a template with frontmatter first', () => {
    expect(skillTemplate({ name: 'a', description: 'd' }).startsWith('---\nname: a\n')).toBe(true)
  })
})
