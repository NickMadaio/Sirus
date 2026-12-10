import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { ToolDefinition } from '@sirus/contracts'
import { tempDir } from '../testing/harness.js'
import { UNTRUSTED_PROJECT_MESSAGE, type LoadedSkill } from './skill-format.js'
import type { SkillSnapshot } from './skill-store.js'
import { refusePath } from './skill-files.js'
import { createSkillTools } from './skill-tools.js'

function makeSkill(): LoadedSkill {
  const root = tempDir('skill-files')
  const outside = tempDir('skill-outside')
  const folder = join(root, 'demo')
  mkdirSync(join(folder, 'refs'), { recursive: true })
  mkdirSync(join(folder, 'scripts'))
  writeFileSync(join(folder, 'SKILL.md'), 'ignored')
  writeFileSync(join(folder, 'refs', 'style.md'), 'Use short words.')
  writeFileSync(join(folder, 'scripts', 'run.sh'), 'echo hi')
  writeFileSync(join(folder, 'blob.bin'), Buffer.from([1, 0, 2]))
  writeFileSync(join(folder, 'huge.txt'), 'x'.repeat(70 * 1024))
  writeFileSync(join(outside, 'secret.txt'), 'top secret')
  symlinkSync(join(outside, 'secret.txt'), join(folder, 'leak.txt'))
  symlinkSync(outside, join(folder, 'linked-dir'))
  return {
    valid: true,
    name: 'demo',
    description: 'A demo.',
    whenToUse: undefined,
    body: 'Step one.\nStep two.',
    source: 'global',
    folder,
    realFolder: folder,
  }
}

const ctx = { signal: new AbortController().signal } as never

async function run(tool: ToolDefinition | undefined, input: unknown) {
  if (tool === undefined) throw new Error('missing tool')
  return tool.run(input, ctx)
}

const snapshot = (skills: LoadedSkill[], extra: Partial<SkillSnapshot> = {}): SkillSnapshot => ({
  skills,
  broken: [],
  untrusted: [],
  disabled: new Set(),
  ...extra,
})

function tools(extra: Partial<SkillSnapshot> = {}) {
  const demo = makeSkill()
  const off = { ...demo, name: 'off' }
  const list = createSkillTools({
    skills: [demo],
    snapshot: snapshot([demo, off], { disabled: new Set(['off']), ...extra }),
  })
  return {
    use: list.find((t) => t.spec.name === 'use_skill'),
    read: list.find((t) => t.spec.name === 'read_skill_file'),
  }
}

describe('skill tools', () => {
  it('offers nothing without skills', () => {
    expect(createSkillTools({ skills: [], snapshot: snapshot([]) })).toEqual([])
  })

  it('are read-only and low risk', () => {
    const { use, read } = tools()
    for (const tool of [use, read]) {
      expect(tool?.tier).toBe('auto')
      expect(tool?.sideEffects).toBe('none')
    }
  })

  it('use_skill returns the body, the folder, the other files and the script note, untrusted', async () => {
    const result = await run(tools().use, { name: 'demo' })
    expect(result.ok).toBe(true)
    expect(result.untrusted).toBe(true)
    expect(result.content).toContain('Step one.')
    expect(result.content).toContain('- refs/style.md')
    expect(result.content).toContain('- scripts/run.sh')
    expect(result.content).not.toContain('- SKILL.md')
    expect(result.content).not.toContain('leak.txt')
    expect(result.content).not.toContain('linked-dir')
    expect(result.content).toContain('never run for you')
  })

  it('use_skill refuses unknown and disabled skills', async () => {
    const { use } = tools()
    const unknown = await run(use, { name: 'nope' })
    expect(unknown.ok).toBe(false)
    expect(unknown.content).toContain('No skill named nope.')
    expect(unknown.content).toContain('demo')
    const off = await run(use, { name: 'off' })
    expect(off.ok).toBe(false)
    expect(off.content).toContain('The skill off is switched off in Settings.')
  })

  it('says why a broken or untrusted skill is refused, each in its own words', async () => {
    const { use, read } = tools({
      broken: [
        {
          valid: false,
          name: 'bad',
          source: 'global',
          folder: '/x/bad',
          problems: ['no frontmatter.'],
        },
      ],
      untrusted: [
        { valid: false, name: 'theirs', source: 'project', folder: '/p/theirs', problems: [] },
      ],
    })
    expect((await run(use, { name: 'bad' })).content).toContain(
      "The skill bad couldn't be loaded: no frontmatter.",
    )
    expect((await run(use, { name: 'theirs' })).content).toContain(UNTRUSTED_PROJECT_MESSAGE)
    expect((await run(read, { name: 'theirs', path: 'a' })).content).toContain(
      UNTRUSTED_PROJECT_MESSAGE,
    )
  })

  it('read_skill_file reads a text file inside the folder, untrusted', async () => {
    const result = await run(tools().read, { name: 'demo', path: 'refs/style.md' })
    expect(result).toMatchObject({ ok: true, untrusted: true, content: 'Use short words.' })
  })

  it('read_skill_file refuses escapes, links, big and binary files', async () => {
    const { read } = tools()
    const refuse = async (path: string): Promise<string> => {
      const result = await run(read, { name: 'demo', path })
      expect(result.ok).toBe(false)
      return result.content
    }
    expect(await refuse('../x.txt')).toContain('..')
    expect(await refuse('refs/../../x')).toContain('..')
    expect(await refuse('/etc/passwd')).toContain('relative')
    expect(await refuse('leak.txt')).toContain('leaves the skill folder')
    expect(await refuse('linked-dir/secret.txt')).toContain('leaves the skill folder')
    expect(await refuse('huge.txt')).toContain('larger than 64 KB')
    expect(await refuse('blob.bin')).toContain('binary')
    expect(await refuse('refs')).toContain('not a file')
    expect(await refuse('missing.md')).toContain('No file')
  })

  it('read_skill_file refuses an unknown skill', async () => {
    expect((await run(tools().read, { name: 'other', path: 'a' })).ok).toBe(false)
  })

  it('refusePath rejects empty, NUL, drive and backslash-parent paths', () => {
    expect(refusePath(' ')).toBeDefined()
    expect(refusePath('a\0b')).toBeDefined()
    expect(refusePath('C:\\x')).toBeDefined()
    expect(refusePath('a\\..\\b')).toBeDefined()
    expect(refusePath('a/b.md')).toBeUndefined()
  })

  it('use_skill says when a skill has no body or files', async () => {
    const empty = { ...makeSkill(), body: '', realFolder: tempDir('empty-skill') }
    const [use] = createSkillTools({ skills: [empty], snapshot: snapshot([empty]) })
    const result = await run(use, { name: 'demo' })
    expect(result.content).toContain('no instructions')
    expect(result.content).toContain('no other files')
  })
})
