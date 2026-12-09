import { promises as fsp } from 'node:fs'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { confirmInside, resolveNotePath } from './note-path.js'
import { cleanupTemp, tempDir } from './test-helpers.js'

afterEach(cleanupTemp)

describe('resolveNotePath and the .brain guard', () => {
  it.each(['.brain/brain.json', '.Brain/brain.json', '.BRAIN/locks/x', '.bRaIn', '.Brain'])(
    'refuses %s whatever its case (case-insensitive volumes)',
    async (input) => {
      const root = await tempDir()
      await expect(resolveNotePath(root, input)).rejects.toMatchObject({ code: 'policy_denied' })
    },
  )

  it('allows the internal folder when asked, and leaves look-alike names alone', async () => {
    const root = await tempDir()
    expect((await resolveNotePath(root, '.Brain/brain.json', true)).rel).toBe('.Brain/brain.json')
    expect((await resolveNotePath(root, '.brainstorm/x.md')).rel).toBe('.brainstorm/x.md')
    expect((await resolveNotePath(root, 'Notes/.brain/x.md')).rel).toBe('Notes/.brain/x.md')
  })
})

describe('names that merely start with two dots', () => {
  it('are notes like any other, while a real parent escape is still refused', async () => {
    const root = await tempDir()
    expect((await resolveNotePath(root, '..foo.md')).rel).toBe('..foo.md')
    expect((await resolveNotePath(root, '...md')).rel).toBe('...md')
    await expect(resolveNotePath(root, '../x.md')).rejects.toMatchObject({ code: 'policy_denied' })
    await expect(resolveNotePath(root, '..')).rejects.toMatchObject({ code: 'policy_denied' })
  })
})

describe('confirmInside', () => {
  it('gives the real path of a file that is inside', async () => {
    const root = await tempDir()
    await fsp.writeFile(path.join(root, 'a.md'), '# A')
    const real = await confirmInside(root, path.join(root, 'a.md'))
    expect(real).toBe(await fsp.realpath(path.join(root, 'a.md')))
  })

  it('refuses a file swapped for a link that leaves, after the first check', async () => {
    const root = await tempDir()
    const elsewhere = await tempDir()
    await fsp.writeFile(path.join(elsewhere, 'secret.md'), 'hunter2')
    const target = path.join(root, 'a.md')
    await fsp.writeFile(target, '# A')
    await resolveNotePath(root, 'a.md')
    await fsp.rm(target)
    await fsp.symlink(path.join(elsewhere, 'secret.md'), target)
    await expect(confirmInside(root, target)).rejects.toMatchObject({ code: 'policy_denied' })
  })
})
