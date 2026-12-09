import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { createPlatform, type ExecFn } from '@sirus/platform'
import { useSandbox } from './__fixtures__/kit.js'
import { createListDirTool } from './list-dir.js'
import { createReadFileTool } from './read-file.js'
import { createSearchFilesTool } from './search-files.js'
import { globToRegExp, matchesGlob } from './glob.js'

const sandbox = useSandbox()

describe('read_file', () => {
  const tool = createReadFileTool()

  it('numbers lines and marks content untrusted', async () => {
    const { workspace, ctx } = sandbox()
    await writeFile(join(workspace, 'a.txt'), 'one\ntwo\nthree\n')
    const result = await tool.run({ path: 'a.txt' }, ctx())
    expect(result).toMatchObject({ ok: true, untrusted: true, content: '1\tone\n2\ttwo\n3\tthree' })
  })

  it('reads a window by offset and limit and says how to continue', async () => {
    const { workspace, ctx } = sandbox()
    await writeFile(join(workspace, 'a.txt'), 'a\nb\nc\nd\ne\n')
    const result = await tool.run({ path: 'a.txt', offset: 2, limit: 2 }, ctx())
    expect(result.content).toBe('2\tb\n3\tc\n[showing lines 2-3 of 5; use offset=4 to continue]')
  })

  it('stops at the byte cap', async () => {
    const { workspace, ctx } = sandbox()
    await writeFile(
      join(workspace, 'a.txt'),
      Array.from({ length: 100 }, (_, i) => `line number ${i}`).join('\n'),
    )
    const result = await tool.run({ path: 'a.txt', maxBytes: 200 }, ctx())
    expect(result.content).toContain('use offset=')
  })

  it('refuses binary files, folders, missing files and bad offsets', async () => {
    const { workspace, ctx } = sandbox()
    await writeFile(join(workspace, 'b.bin'), Buffer.from([1, 0, 2]))
    await writeFile(join(workspace, 'a.txt'), 'x\n')
    await writeFile(join(workspace, 'empty.txt'), '')
    expect(await tool.run({ path: 'b.bin' }, ctx())).toMatchObject({
      ok: false,
      error: { code: 'unsupported' },
    })
    expect(await tool.run({ path: '.' }, ctx())).toMatchObject({
      ok: false,
      error: { code: 'validation' },
    })
    expect(await tool.run({ path: 'nope' }, ctx())).toMatchObject({
      ok: false,
      error: { code: 'tool_failed' },
    })
    expect(await tool.run({ path: 'a.txt', offset: 9 }, ctx())).toMatchObject({ ok: false })
    expect((await tool.run({ path: 'empty.txt' }, ctx())).content).toBe('[empty file]')
  })

  it('is auto tier with no side effects', () => {
    expect([tool.tier, tool.sideEffects]).toEqual(['auto', 'none'])
  })
})

describe('list_dir', () => {
  const tool = createListDirTool()

  it('lists a tree, skipping node_modules and .git', async () => {
    const { workspace, ctx } = sandbox()
    await mkdir(join(workspace, 'src/deep/deeper'), { recursive: true })
    await mkdir(join(workspace, 'node_modules/x'), { recursive: true })
    await mkdir(join(workspace, '.git'))
    await writeFile(join(workspace, 'src/a.ts'), '')
    await writeFile(join(workspace, 'src/deep/deeper/z.ts'), '')
    const result = await tool.run({}, ctx())
    expect(result.content).toBe('src/\n  a.ts\n  deep/')
    const full = await tool.run({ depth: 4, includeIgnored: true }, ctx())
    expect(full.content).toContain('node_modules/')
    expect(full.content).toContain('z.ts')
  })

  it('reports empty, missing and non-folder paths, and truncation', async () => {
    const { workspace, ctx } = sandbox()
    expect((await tool.run({}, ctx())).content).toBe('[empty]')
    expect(await tool.run({ path: 'nope' }, ctx())).toMatchObject({
      ok: false,
      error: { code: 'tool_failed' },
    })
    await writeFile(join(workspace, 'f'), '')
    expect(await tool.run({ path: 'f' }, ctx())).toMatchObject({
      ok: false,
      error: { code: 'validation' },
    })
    for (let i = 0; i < 520; i += 1)
      await writeFile(join(workspace, `f${String(i).padStart(3, '0')}`), '')
    expect((await tool.run({}, ctx())).content).toContain('[truncated at 500 entries')
  })
})

describe('glob', () => {
  it('matches names, paths and wildcards', () => {
    expect(matchesGlob('*.ts', 'src/a.ts')).toBe(true)
    expect(matchesGlob('*.ts', 'src/a.js')).toBe(false)
    expect(matchesGlob('src/**/*.ts', 'src/x/y/a.ts')).toBe(true)
    expect(globToRegExp('a?.c').test('ab.c')).toBe(true)
    expect(globToRegExp('a.c').test('abc')).toBe(false)
  })
})

describe('search_files', () => {
  async function seed(workspace: string): Promise<void> {
    await mkdir(join(workspace, 'src'), { recursive: true })
    await mkdir(join(workspace, 'node_modules'), { recursive: true })
    await writeFile(join(workspace, 'src/a.ts'), 'const Alpha = 1\nconst beta = 2\n')
    await writeFile(join(workspace, 'src/b.md'), 'alpha in markdown\n')
    await writeFile(join(workspace, 'node_modules/n.js'), 'alpha hidden\n')
    await writeFile(join(workspace, 'src/c.bin'), Buffer.from([0, 97, 108, 112, 104, 97]))
  }

  it('falls back to a pure Node search when rg is missing', async () => {
    const { workspace, ctx, deps } = sandbox()
    await seed(workspace)
    const tool = createSearchFilesTool(deps().platform)
    const result = await tool.run({ pattern: 'alpha', ignoreCase: true }, ctx())
    expect(result.content).toBe('src/a.ts:1: const Alpha = 1\nsrc/b.md:1: alpha in markdown')
    expect(result.untrusted).toBe(true)
  })

  it('supports literals, globs, caps, single files and no matches', async () => {
    const { workspace, ctx, deps } = sandbox()
    await seed(workspace)
    const tool = createSearchFilesTool(deps().platform)
    expect((await tool.run({ pattern: 'a.pha', literal: true }, ctx())).content).toBe('No matches.')
    expect(
      (await tool.run({ pattern: 'alpha', ignoreCase: true, glob: '*.md' }, ctx())).content,
    ).toBe('src/b.md:1: alpha in markdown')
    expect((await tool.run({ pattern: 'const', maxResults: 1 }, ctx())).content).toContain(
      '[stopped at 1 results',
    )
    expect((await tool.run({ pattern: 'beta', path: 'src/a.ts' }, ctx())).content).toContain(
      'const beta = 2',
    )
  })

  it('reports bad regexes and missing paths', async () => {
    const { ctx, deps } = sandbox()
    const tool = createSearchFilesTool(deps().platform)
    expect(await tool.run({ pattern: '(' }, ctx())).toMatchObject({
      ok: false,
      error: { code: 'validation' },
    })
    expect(await tool.run({ pattern: 'x', path: 'missing' }, ctx())).toMatchObject({
      ok: false,
      error: { code: 'tool_failed' },
    })
  })

  it('uses rg through exec when it is available', async () => {
    const { workspace, ctx } = sandbox()
    const calls: (readonly string[])[] = []
    const exec: ExecFn = (_command, args) => {
      calls.push(args)
      return Promise.resolve({
        code: 0,
        stdout: `${workspace}/src/a.ts:3:hit here\nnot a match row\n${workspace}/x.ts:9:more\n`,
        stderr: '',
      })
    }
    const platform = createPlatform({ env: {}, exec })
    const tool = createSearchFilesTool(platform)
    const result = await tool.run(
      { pattern: 'hit', literal: true, ignoreCase: true, glob: '*.ts', maxResults: 5 },
      ctx(),
    )
    expect(result.content).toBe('src/a.ts:3: hit here\nx.ts:9: more')
    expect(calls[0]).toEqual(
      expect.arrayContaining(['--fixed-strings', '--ignore-case', '--glob', '*.ts']),
    )
  })

  it('treats rg exit 1 as no matches and other failures as a reason to fall back', async () => {
    const { workspace, ctx } = sandbox()
    await seed(workspace)
    const none = createSearchFilesTool(
      createPlatform({ env: {}, exec: () => Promise.resolve({ code: 1, stdout: '', stderr: '' }) }),
    )
    expect((await none.run({ pattern: 'alpha' }, ctx())).content).toBe('No matches.')
    const broken = createSearchFilesTool(
      createPlatform({
        env: {},
        exec: () => Promise.resolve({ code: 2, stdout: '', stderr: 'bad' }),
      }),
    )
    expect((await broken.run({ pattern: 'beta' }, ctx())).content).toContain('src/a.ts:2')
  })
})
