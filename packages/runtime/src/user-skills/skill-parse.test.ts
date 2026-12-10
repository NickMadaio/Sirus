import { describe, expect, it } from 'vitest'
import { parseSkillFile } from './skill-parse.js'

const file = (front: string, body = 'Do the thing.\n'): string => `---\n${front}\n---\n${body}`

describe('parseSkillFile', () => {
  it('reads name, description, when_to_use and the body', () => {
    const result = parseSkillFile(
      file(
        'name: weekly-review\ndescription: Summarize the week.\nwhen_to_use: On Fridays.',
        '\n# Steps\n1. Go\n',
      ),
    )
    expect(result).toEqual({
      ok: true,
      skill: {
        name: 'weekly-review',
        description: 'Summarize the week.',
        whenToUse: 'On Fridays.',
        body: '# Steps\n1. Go',
      },
    })
  })

  it('reads quoted, folded and literal descriptions and ignores other keys', () => {
    const quoted = parseSkillFile(
      file('name: a\ndescription: "Say \\"hi\\": loudly"\nlicense: MIT'),
    )
    expect(quoted.ok && quoted.skill.description).toBe('Say "hi": loudly')
    const single = parseSkillFile(file("name: a\ndescription: 'it''s fine'"))
    expect(single.ok && single.skill.description).toBe("it's fine")
    const folded = parseSkillFile(file('name: a\ndescription: >\n  first line\n  second line'))
    expect(folded.ok && folded.skill.description).toBe('first line second line')
    const literal = parseSkillFile(file('name: a\ndescription: |\n  one\n  two'))
    expect(literal.ok && literal.skill.description).toBe('one\ntwo')
    const continued = parseSkillFile(
      file('name: a\ndescription: starts here\n  and goes on # not cut'),
    )
    expect(continued.ok && continued.skill.description).toBe('starts here and goes on # not cut')
    const comment = parseSkillFile(file('name: a\ndescription: plain text # note'))
    expect(comment.ok && comment.skill.description).toBe('plain text')
  })

  it('accepts a byte order mark and Windows line endings', () => {
    const text = '﻿---\r\nname: a\r\ndescription: d\r\n---\r\nBody\r\n'
    expect(parseSkillFile(text).ok).toBe(true)
  })

  it('says why a file is not a skill', () => {
    expect(parseSkillFile('# just text')).toMatchObject({
      ok: false,
      problems: [expect.stringContaining('no frontmatter')],
    })
    const missing = parseSkillFile(file('name: a'))
    expect(missing).toMatchObject({ ok: false, name: 'a', problems: ['description is missing.'] })
    const noName = parseSkillFile(file('description: d'))
    expect(noName).toMatchObject({ ok: false, problems: ['name is missing.'] })
    const bad = parseSkillFile(file('name: Bad_Name\ndescription: d'))
    expect(bad).toMatchObject({ ok: false, problems: [expect.stringContaining('name:')] })
    const long = parseSkillFile(file(`name: ${'a'.repeat(65)}\ndescription: ${'d'.repeat(1025)}`))
    expect(long.ok).toBe(false)
    expect(!long.ok && long.problems).toHaveLength(2)
  })
})
