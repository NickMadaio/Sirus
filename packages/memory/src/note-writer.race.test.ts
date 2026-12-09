import { promises as fsp } from 'node:fs'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type * as FsUtil from './fs-util.js'
import { cleanupTemp, fixedClock, makeBrain, tempDir } from './test-helpers.js'

afterEach(cleanupTemp)

// The writer looks, finds no note, and Obsidian creates one before the writer commits.
vi.mock('./fs-util.js', async (importOriginal) => {
  const real = await importOriginal<typeof FsUtil>()
  return {
    ...real,
    readTextIfExists: async (file: string) => {
      const content = await real.readTextIfExists(file)
      if (file.endsWith('race.md') && content === null) {
        await fsp.writeFile(file, 'created by Obsidian in the gap')
        return null
      }
      return content
    },
  }
})

describe('creating a note under a race', () => {
  it('reports "exists" and keeps the other writer\'s file', async () => {
    const { createNoteWriter } = await import('./note-writer.js')
    const brain = await makeBrain(await tempDir())
    const writer = createNoteWriter({ brain, clock: fixedClock, host: 'h1' })
    const result = await writer.write('Inbox/race.md', 'mine', null)
    expect(result).toMatchObject({ ok: false, reason: 'exists' })
    expect(await fsp.readFile(path.join(brain.root, 'Inbox/race.md'), 'utf8')).toBe(
      'created by Obsidian in the gap',
    )
    expect(
      (await fsp.readdir(path.join(brain.root, 'Inbox'))).filter((n) => n.endsWith('.tmp')),
    ).toEqual([])
  })
})
