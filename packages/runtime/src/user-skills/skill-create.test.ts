import { existsSync, mkdirSync, readFileSync } from 'node:fs'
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
