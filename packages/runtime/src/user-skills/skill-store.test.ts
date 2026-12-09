import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { tempDir } from '../testing/harness.js'
import { MAX_SKILLS, SHADOWED_MESSAGE, UNTRUSTED_PROJECT_MESSAGE } from './skill-format.js'
import { createSkillStore, enabledSkills, refusalFor } from './skill-store.js'

const md = (name: string, description = `Does ${name}.`): string =>
  `---\nname: ${name}\ndescription: ${description}\n---\nBody of ${name}.\n`

function skill(root: string, folder: string, text: string): string {
  const dir = join(root, folder)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'SKILL.md'), text)
  return dir
}

function setup(options: { disabled?: string[]; ttlMs?: number; trusted?: string[] } = {}) {
  const home = tempDir('skills-home')
  const globalDir = join(home, 'SIRUS', 'Skills')
  const project = tempDir('skills-project')
  const projectRoot = join(project, '.sirus', 'skills')
  let now = 0
  const store = createSkillStore({
    globalDir,
    disabled: options.disabled ?? [],
    trustedProjects: options.trusted ?? [],
    now: () => now,
    ...(options.ttlMs === undefined ? {} : { ttlMs: options.ttlMs }),
  })
  return {
    store,
    globalDir,
    project,
    mine: { id: 'p1', folder: project },
    projectRoot,
    home,
    advance: (ms: number) => {
      now += ms
    },
  }
}

describe('skill store', () => {
  it('finds global skills, and the project skills only when the folder is given', async () => {
    const t = setup({ trusted: ['p1'] })
    skill(t.globalDir, 'a', md('a'))
    skill(t.projectRoot, 'b', md('b'))
    expect((await t.store.snapshot()).skills.map((s) => s.name)).toEqual(['a'])
    const both = await t.store.snapshot(t.mine)
    expect(both.skills.map((s) => [s.name, s.source])).toEqual([
      ['a', 'global'],
      ['b', 'project'],
    ])
  })

  it('lets the global skill win a name clash and reports the project one', async () => {
    const t = setup({ trusted: ['p1'] })
    skill(t.globalDir, 'x', md('x', 'from global'))
    skill(t.projectRoot, 'x', md('x', 'from project'))
    const snapshot = await t.store.snapshot(t.mine)
    expect(snapshot.skills).toHaveLength(1)
    expect(snapshot.skills[0]).toMatchObject({ source: 'global', description: 'from global' })
    expect(snapshot.broken).toEqual([
      expect.objectContaining({ name: 'x', source: 'project', problems: [SHADOWED_MESSAGE] }),
    ])
  })

  it('sets a project skill aside until the project is trusted', async () => {
    const t = setup()
    skill(t.globalDir, 'g', md('g'))
    skill(t.projectRoot, 'p', md('p'))
    skill(t.projectRoot, 'bad', '# no frontmatter')
    const snapshot = await t.store.snapshot(t.mine)
    expect(snapshot.skills.map((s) => s.name)).toEqual(['g'])
    expect(snapshot.untrusted.map((s) => s.name).sort()).toEqual(['bad', 'p'])
    expect(snapshot.broken).toEqual([])
    const trusted = setup({ trusted: ['other'] })
    skill(trusted.projectRoot, 'p', md('p'))
    expect((await trusted.store.snapshot(trusted.mine)).skills).toEqual([])
  })

  it('trusts one project by id, not another with the same folder name', async () => {
    const t = setup({ trusted: ['p1'] })
    skill(t.projectRoot, 'p', md('p'))
    expect((await t.store.snapshot(t.mine)).skills.map((s) => s.name)).toEqual(['p'])
    const other = await t.store.snapshot({ id: 'p2', folder: t.project })
    expect(other.skills).toEqual([])
    expect(other.untrusted).toHaveLength(1)
  })

  it('explains why a skill cannot be used, in one sentence each', async () => {
    const t = setup({ disabled: ['off'], trusted: [] })
    skill(t.globalDir, 'on', md('on'))
    skill(t.globalDir, 'off', md('off'))
    skill(t.globalDir, 'bad', '# no frontmatter')
    skill(t.projectRoot, 'theirs', md('theirs'))
    const snapshot = await t.store.snapshot(t.mine)
    expect(refusalFor(snapshot, 'on')).toBeUndefined()
    expect(refusalFor(snapshot, 'off')).toBe('The skill off is switched off in Settings.')
    expect(refusalFor(snapshot, 'bad')).toMatch(/^The skill bad couldn't be loaded: .*frontmatter/)
    expect(refusalFor(snapshot, 'theirs')).toBe(UNTRUSTED_PROJECT_MESSAGE)
    expect(refusalFor(snapshot, 'nope')).toBe('No skill named nope.')
  })

  it('reports a skills folder that cannot be read instead of hiding it', async () => {
    const t = setup()
    mkdirSync(join(t.globalDir, '..'), { recursive: true })
    writeFileSync(t.globalDir, 'a file where the folder should be')
    const snapshot = await t.store.snapshot()
    expect(snapshot.skills).toEqual([])
    expect(snapshot.broken).toEqual([
      expect.objectContaining({
        source: 'global',
        problems: [expect.stringContaining('cannot be read')],
      }),
    ])
  })

  it('reports invalid skills with their problems and never throws', async () => {
    const t = setup()
    skill(t.globalDir, 'good', md('good'))
    skill(t.globalDir, 'no-front', '# nothing\n')
    skill(t.globalDir, 'no-desc', '---\nname: no-desc\n---\nx')
    skill(t.globalDir, 'big', `${md('big')}${'x'.repeat(70 * 1024)}`)
    mkdirSync(join(t.globalDir, 'empty-folder'))
    writeFileSync(join(t.globalDir, 'stray.txt'), 'not a folder')
    const snapshot = await t.store.snapshot()
    expect(snapshot.skills.map((s) => s.name)).toEqual(['good'])
    const problems = Object.fromEntries(snapshot.broken.map((b) => [b.name, b.problems.join(' ')]))
    expect(problems['no-front']).toContain('no frontmatter')
    expect(problems['no-desc']).toContain('description is missing')
    expect(problems.big).toContain('larger than 64 KB')
    expect(Object.keys(problems)).not.toContain('empty-folder')
  })

  it('reports a second folder with the same name', async () => {
    const t = setup()
    skill(t.globalDir, 'one', md('same'))
    skill(t.globalDir, 'two', md('same'))
    const snapshot = await t.store.snapshot()
    expect(snapshot.skills.map((s) => s.folder)).toEqual([join(t.globalDir, 'one')])
    expect(snapshot.broken[0]?.problems[0]).toContain('already uses the name')
  })

  it('does not look deeper than one folder', async () => {
    const t = setup()
    skill(t.globalDir, 'group/inner', md('inner'))
    expect((await t.store.snapshot()).skills).toEqual([])
  })

  it('ignores a skill folder linked from outside its root, and a SKILL.md linked out', async () => {
    const t = setup()
    const outside = tempDir('outside')
    skill(outside, 'evil', md('evil'))
    mkdirSync(t.globalDir, { recursive: true })
    symlinkSync(join(outside, 'evil'), join(t.globalDir, 'evil'))
    const sneaky = join(t.globalDir, 'sneaky')
    mkdirSync(sneaky)
    writeFileSync(join(outside, 'secret.md'), md('sneaky'))
    symlinkSync(join(outside, 'secret.md'), join(sneaky, 'SKILL.md'))
    skill(t.globalDir, 'fine', md('fine'))
    const snapshot = await t.store.snapshot()
    expect(snapshot.skills.map((s) => s.name)).toEqual(['fine'])
    expect(snapshot.broken.map((b) => b.name).sort()).toEqual(['evil', 'sneaky'])
  })

  it('follows a link that stays inside the root', async () => {
    const t = setup()
    skill(t.globalDir, 'real', md('real'))
    symlinkSync(join(t.globalDir, 'real'), join(t.globalDir, 'alias'))
    const names = (await t.store.snapshot()).skills.map((s) => s.name)
    expect(names).toEqual(['real'])
  })

  it('caps the number of skills', async () => {
    const t = setup()
    for (let i = 0; i < MAX_SKILLS + 20; i += 1) {
      const name = `s${String(i).padStart(3, '0')}`
      skill(t.globalDir, name, md(name))
    }
    expect((await t.store.snapshot()).skills).toHaveLength(MAX_SKILLS)
  })

  it('marks disabled skills and leaves them out of the enabled list', async () => {
    const t = setup({ disabled: ['b'] })
    skill(t.globalDir, 'a', md('a'))
    skill(t.globalDir, 'b', md('b'))
    const snapshot = await t.store.snapshot()
    expect(snapshot.skills).toHaveLength(2)
    expect(enabledSkills(snapshot).map((s) => s.name)).toEqual(['a'])
  })

  it('reuses a scan for the TTL, then sees a newly dropped skill', async () => {
    const t = setup({ ttlMs: 1000 })
    skill(t.globalDir, 'a', md('a'))
    expect((await t.store.snapshot()).skills).toHaveLength(1)
    skill(t.globalDir, 'b', md('b'))
    t.advance(500)
    expect((await t.store.snapshot()).skills).toHaveLength(1)
    t.advance(600)
    expect((await t.store.snapshot()).skills).toHaveLength(2)
    skill(t.globalDir, 'c', md('c'))
    t.store.invalidate()
    expect((await t.store.snapshot()).skills).toHaveLength(3)
  })

  it('treats a missing skills folder as no skills', async () => {
    const t = setup()
    expect(await t.store.snapshot(t.mine)).toMatchObject({ skills: [], broken: [] })
  })
})
