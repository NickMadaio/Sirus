import { mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { useSandbox } from './__fixtures__/kit.js'
import { createDeletePathsTool } from './delete-paths.js'
import { createEditFileTool } from './edit-file.js'
import { createWriteFileTool } from './write-file.js'

const sandbox = useSandbox()
const exists = (path: string): Promise<boolean> =>
  stat(path).then(
    () => true,
    () => false,
  )

describe('edit_file', () => {
  it('applies edits, shows a diff and checkpoints first', async () => {
    const { workspace, ctx, deps, checkpoints } = sandbox()
    const file = join(workspace, 'a.ts')
    await writeFile(file, 'const a = 1\nconst b = 2\n')
    const tool = createEditFileTool(deps())
    const result = await tool.run(
      { path: 'a.ts', edits: [{ search: 'const b = 2', replace: 'const b = 3' }] },
      ctx(),
    )
    expect(result.ok).toBe(true)
    expect(result.content).toContain('-const b = 2')
    expect(result.content).toContain('+const b = 3')
    expect(await readFile(file, 'utf8')).toBe('const a = 1\nconst b = 3\n')
    await checkpoints.undo()
    expect(await readFile(file, 'utf8')).toBe('const a = 1\nconst b = 2\n')
  })

  it('mentions loose matches', async () => {
    const { workspace, ctx, deps } = sandbox()
    await writeFile(join(workspace, 'a.ts'), 'if (x) {\n    run()\n}\n')
    const result = await createEditFileTool(deps()).run(
      {
        path: 'a.ts',
        edits: [
          { search: 'run()', replace: 'go()' },
          { search: 'if (x) {\ngo()\n}', replace: 'if (x) {\n    stop()\n}' },
        ],
      },
      ctx(),
    )
    expect(result.content).toContain('1 matched loosely')
  })

  it('rejects ambiguous, missing and no-op edits without writing', async () => {
    const { workspace, ctx, deps, checkpoints } = sandbox()
    const file = join(workspace, 'a.txt')
    await writeFile(file, 'x\ny\nx\n')
    const tool = createEditFileTool(deps())
    const ambiguous = await tool.run(
      { path: 'a.txt', edits: [{ search: 'x', replace: 'z' }] },
      ctx(),
    )
    expect(ambiguous).toMatchObject({ ok: false, error: { code: 'validation' } })
    expect(ambiguous.content).toContain('lines 1, 3')
    expect(
      await tool.run({ path: 'a.txt', edits: [{ search: 'y', replace: 'y' }] }, ctx()),
    ).toMatchObject({ ok: false })
    expect(
      await tool.run({ path: 'gone.txt', edits: [{ search: 'a', replace: 'b' }] }, ctx()),
    ).toMatchObject({ ok: false, error: { code: 'tool_failed' } })
    expect(await readFile(file, 'utf8')).toBe('x\ny\nx\n')
    expect(await checkpoints.list()).toEqual([])
  })

  it('is confirm tier with local side effects and validates input', () => {
    const tool = createEditFileTool(sandbox().deps())
    expect([tool.tier, tool.sideEffects]).toEqual(['confirm', 'local'])
    expect(tool.inputSchema.safeParse({ path: 'a', edits: [] }).success).toBe(false)
    expect(tool.spec.parameters).toMatchObject({ type: 'object' })
  })
})

describe('write_file', () => {
  it('creates files with parent folders and undo removes them', async () => {
    const { workspace, ctx, deps, checkpoints } = sandbox()
    const tool = createWriteFileTool(deps())
    const result = await tool.run({ path: 'new/dir/f.txt', content: 'a\nb' }, ctx())
    expect(result.content).toBe('Created new/dir/f.txt (2 lines).')
    await checkpoints.undo()
    expect(await exists(join(workspace, 'new/dir/f.txt'))).toBe(false)
  })

  it('overwrites a short file with a diff and can undo it', async () => {
    const { workspace, ctx, deps, checkpoints } = sandbox()
    const file = join(workspace, 'f.txt')
    await writeFile(file, 'old\n')
    const tool = createWriteFileTool(deps())
    expect((await tool.run({ path: 'f.txt', content: 'new\n' }, ctx())).content).toContain('+new')
    expect((await tool.run({ path: 'f.txt', content: 'new\n' }, ctx())).content).toContain(
      '(no change)',
    )
    await checkpoints.undo('turn1')
    expect(await readFile(file, 'utf8')).toBe('old\n')
  })

  it('refuses to overwrite a long file or a folder', async () => {
    const { workspace, ctx, deps, checkpoints } = sandbox()
    const long = join(workspace, 'long.txt')
    await writeFile(long, Array.from({ length: 250 }, (_, i) => `l${i}`).join('\n'))
    await mkdir(join(workspace, 'folder'))
    const tool = createWriteFileTool(deps())
    const refused = await tool.run({ path: 'long.txt', content: 'x' }, ctx())
    expect(refused.ok).toBe(false)
    expect(refused.content).toContain('edit_file')
    expect(await tool.run({ path: 'folder', content: 'x' }, ctx())).toMatchObject({ ok: false })
    expect(await checkpoints.list()).toEqual([])
  })
})

describe('delete_paths', () => {
  async function three(workspace: string): Promise<readonly string[]> {
    const names = ['one.txt', 'two.txt', 'three.txt']
    for (const name of names) await writeFile(join(workspace, name), `content of ${name}`)
    return names
  }

  it('moves files to the trash and undo restores them', async () => {
    const { workspace, appData, ctx, deps, checkpoints } = sandbox()
    await three(workspace)
    const tool = createDeletePathsTool(deps())
    const result = await tool.run({ paths: ['one.txt', 'two.txt'] }, ctx())
    expect(result.ok).toBe(true)
    expect(await exists(join(workspace, 'one.txt'))).toBe(false)
    const batches = await readdir(join(appData, 'trash'))
    expect(batches).toEqual(['2026-01-02T03-04-05-000Z'])
    expect(await readdir(join(appData, 'trash', batches[0] ?? ''))).toEqual([
      '0-one.txt',
      '1-two.txt',
    ])
    await checkpoints.undo()
    expect(await readFile(join(workspace, 'one.txt'), 'utf8')).toBe('content of one.txt')
    expect(await readFile(join(workspace, 'two.txt'), 'utf8')).toBe('content of two.txt')
    expect(await readdir(join(appData, 'trash', batches[0] ?? ''))).toEqual([])
  })

  it('deletes exactly the approved two of three', async () => {
    const { workspace, ctx, deps } = sandbox()
    await three(workspace)
    const tool = createDeletePathsTool(deps())
    const approved = [join(workspace, 'one.txt'), 'three.txt']
    const result = await tool.run(
      { paths: ['one.txt', 'two.txt', 'three.txt'] },
      ctx({ approvedItems: approved }),
    )
    expect(result.content).toContain('Deleted 2 of 3.')
    expect(result.content).toContain('two.txt: skipped (not approved)')
    expect(await exists(join(workspace, 'one.txt'))).toBe(false)
    expect(await exists(join(workspace, 'two.txt'))).toBe(true)
    expect(await exists(join(workspace, 'three.txt'))).toBe(false)
  })

  it('deletes nothing when no item is approved', async () => {
    const { workspace, ctx, deps } = sandbox()
    await three(workspace)
    const result = await createDeletePathsTool(deps()).run(
      { paths: ['one.txt'] },
      ctx({ approvedItems: [] }),
    )
    expect(result).toMatchObject({ ok: false, error: { code: 'policy_denied' } })
    expect(await exists(join(workspace, 'one.txt'))).toBe(true)
  })

  it('deletes folders, reports missing paths and fails when all are missing', async () => {
    const { workspace, ctx, deps, checkpoints } = sandbox()
    await mkdir(join(workspace, 'dir'))
    await writeFile(join(workspace, 'dir/f.txt'), 'inside')
    const tool = createDeletePathsTool(deps())
    const mixed = await tool.run({ paths: ['dir', 'ghost'] }, ctx())
    expect(mixed.content).toContain('ghost: not found')
    expect(await exists(join(workspace, 'dir'))).toBe(false)
    await checkpoints.undo()
    expect(await readFile(join(workspace, 'dir/f.txt'), 'utf8')).toBe('inside')
    expect(await tool.run({ paths: ['ghost'] }, ctx())).toMatchObject({
      ok: false,
      error: { code: 'tool_failed' },
    })
  })
})
