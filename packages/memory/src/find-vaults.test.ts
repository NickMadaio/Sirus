import { promises as fsp } from 'node:fs'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createBrain } from './create-brain.js'
import { findBrain } from './find-brain.js'
import { cleanupTemp, tempDir } from './test-helpers.js'

afterEach(cleanupTemp)

async function world() {
  const base = await tempDir()
  return { base, locator: path.join(base, 'home', 'locator.json') }
}

async function vault(base: string, name: string, files: readonly string[] = ['Home.md']) {
  const root = path.join(base, name)
  await fsp.mkdir(path.join(root, '.obsidian'), { recursive: true })
  for (const file of files) {
    await fsp.mkdir(path.dirname(path.join(root, file)), { recursive: true })
    await fsp.writeFile(path.join(root, file), '# note\n')
  }
  return root
}

describe('findBrain: unmarked vaults', () => {
  it('offers an Obsidian vault with notes, and writes nothing into it', async () => {
    const w = await world()
    const root = await vault(w.base, 'Notes', ['00 Inbox/a.md'])
    const result = await findBrain({ locator: w.locator, scanRoots: [w.base] })
    expect(result).toMatchObject({ status: 'choose', why: 'folders-found', candidates: [] })
    expect(result.status === 'choose' && result.folders.map((v) => v.root)).toEqual([root])
    expect(result.status === 'choose' && result.folders[0]?.noteCount).toBe(1)
    await expect(fsp.stat(path.join(root, '.brain'))).rejects.toThrow()
  })

  it('ignores a vault with no notes and a folder without .obsidian', async () => {
    const w = await world()
    await vault(w.base, 'Empty', [])
    await fsp.mkdir(path.join(w.base, 'Plain'))
    await fsp.writeFile(path.join(w.base, 'Plain', 'x.md'), '# x')
    const result = await findBrain({ locator: w.locator, scanRoots: [w.base] })
    expect(result.status).toBe('none')
  })

  it('uses a single marked brain automatically even when vaults exist', async () => {
    const w = await world()
    const { brain } = await createBrain(path.join(w.base, 'Marked'))
    await vault(w.base, 'Notes')
    const result = await findBrain({ locator: w.locator, scanRoots: [w.base] })
    expect(result.status === 'found' && result.brain.root).toBe(brain.root)
  })

  it('lists marked brains and vaults together when there is a choice', async () => {
    const w = await world()
    await createBrain(path.join(w.base, 'A'))
    await createBrain(path.join(w.base, 'B'))
    await vault(w.base, 'Notes')
    const result = await findBrain({ locator: w.locator, scanRoots: [w.base] })
    expect(result).toMatchObject({ status: 'choose', why: 'multiple-found' })
    expect(result.status === 'choose' && result.candidates).toHaveLength(2)
    expect(result.status === 'choose' && result.folders).toHaveLength(1)
  })

  it('does not offer a marked folder as a vault too', async () => {
    const w = await world()
    const { brain } = await createBrain(path.join(w.base, 'Marked'))
    await fsp.mkdir(path.join(brain.root, '.obsidian'))
    await fsp.writeFile(path.join(brain.root, 'a.md'), '# a')
    const result = await findBrain({ locator: w.locator, scanRoots: [w.base] })
    expect(result.status).toBe('found')
  })
})
