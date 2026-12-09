import { mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { createCheckpointStore } from './checkpoints.js'
import { useSandbox } from './__fixtures__/kit.js'

const sandbox = useSandbox()
const exists = (path: string): Promise<boolean> =>
  stat(path).then(
    () => true,
    () => false,
  )

describe('checkpoint store', () => {
  it('restores an overwritten file', async () => {
    const { workspace, checkpoints } = sandbox()
    const file = join(workspace, 'a.txt')
    await writeFile(file, 'original')
    await checkpoints.snapshot('t1', file)
    await writeFile(file, 'changed')
    const result = await checkpoints.undo('t1')
    expect(result.restored).toEqual([file])
    expect(await readFile(file, 'utf8')).toBe('original')
  })

  it('removes a file that did not exist before', async () => {
    const { workspace, checkpoints } = sandbox()
    const file = join(workspace, 'new.txt')
    await checkpoints.snapshot('t1', file)
    await writeFile(file, 'created')
    await checkpoints.undo()
    expect(await exists(file)).toBe(false)
  })

  it('undoes several changes to one file in reverse order', async () => {
    const { workspace, checkpoints } = sandbox()
    const file = join(workspace, 'a.txt')
    await writeFile(file, 'v0')
    await checkpoints.snapshot('t1', file)
    await writeFile(file, 'v1')
    await checkpoints.snapshot('t1', file)
    await writeFile(file, 'v2')
    await checkpoints.undo('t1')
    expect(await readFile(file, 'utf8')).toBe('v0')
  })

  it('undoes the most recent turn first and lists turns in order', async () => {
    const { workspace, checkpoints } = sandbox()
    const a = join(workspace, 'a.txt')
    const b = join(workspace, 'b.txt')
    await writeFile(a, 'a0')
    await writeFile(b, 'b0')
    await checkpoints.snapshot('early', a)
    await writeFile(a, 'a1')
    await checkpoints.snapshot('late', b)
    await writeFile(b, 'b1')
    expect((await checkpoints.list()).map((s) => s.turnId)).toEqual(['early', 'late'])
    expect((await checkpoints.undo()).turnId).toBe('late')
    expect(await readFile(b, 'utf8')).toBe('b0')
    expect(await readFile(a, 'utf8')).toBe('a1')
    expect((await checkpoints.undo()).turnId).toBe('early')
    expect(await checkpoints.list()).toEqual([])
  })

  it('keeps ordering across store instances', async () => {
    const { workspace, root } = sandbox()
    const dir = join(root, 'shared')
    const file = join(workspace, 'a.txt')
    await writeFile(file, 'x')
    await createCheckpointStore(dir).snapshot('one', file)
    const second = createCheckpointStore(dir)
    await second.snapshot('two', file)
    expect((await second.list()).map((s) => s.turnId)).toEqual(['one', 'two'])
  })

  it('restores a deleted folder from the trash', async () => {
    const { workspace, root, checkpoints } = sandbox()
    const folder = join(workspace, 'dir')
    const trashed = join(root, 'trash', 'dir')
    await mkdir(folder)
    await writeFile(join(folder, 'f.txt'), 'inside')
    await checkpoints.snapshotDelete('t1', folder, trashed)
    await mkdir(join(root, 'trash'))
    const { rename } = await import('node:fs/promises')
    await rename(folder, trashed)
    await checkpoints.undo('t1')
    expect(await readFile(join(folder, 'f.txt'), 'utf8')).toBe('inside')
  })

  it('errors when there is nothing to undo or the turn id is unsafe', async () => {
    const { checkpoints, workspace } = sandbox()
    await expect(checkpoints.undo()).rejects.toMatchObject({ code: 'validation' })
    await expect(checkpoints.undo('ghost')).rejects.toMatchObject({ code: 'validation' })
    await expect(checkpoints.snapshot('../x', join(workspace, 'a'))).rejects.toMatchObject({
      code: 'validation',
    })
  })
})
