import { promises as fsp } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { createFixedClock } from '@sirus/contracts'
import { createBrain, createNoteWriter } from '@sirus/memory'
import { createSessionNotes } from './session-memory.js'
import type { SessionRecord } from './session-store.js'
import { tempDir } from './testing/harness.js'

const clock = createFixedClock(Date.parse('2026-12-09T10:00:00.000Z'), 1)

const session: SessionRecord = {
  id: 'sess_1',
  title: 'Plan the staging move',
  projectId: 'Home',
  createdAt: '2026-12-09T09:00:00.000Z',
  updatedAt: '2026-12-09T09:30:00.000Z',
  history: [],
  turnIds: ['t1', 't2', 't3'],
}

async function brain() {
  const base = tempDir('brain')
  const { brain: handle } = await createBrain(path.join(base, 'Brain'), {
    locatorFile: path.join(base, 'locator.json'),
  })
  return { handle, writer: createNoteWriter({ brain: handle, clock }) }
}

async function sessionNotes(root: string): Promise<readonly string[]> {
  const found: string[] = []
  const walk = async (dir: string): Promise<void> => {
    for (const entry of await fsp.readdir(dir, { withFileTypes: true }).catch(() => [])) {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) await walk(full)
      else if (full.includes(`${path.sep}Sessions${path.sep}`)) found.push(full)
    }
  }
  await walk(root)
  return found
}

describe('session notes for compaction', () => {
  it('writes the session note once and logs every compaction in it', async () => {
    const { handle, writer } = await brain()
    const hooks = createSessionNotes({ brain: handle, writer }).hooksFor(session)
    await hooks.flush?.({ sessionId: 'sess_1', from: 1, to: 10, messages: [] })
    await hooks.archived?.({
      sessionId: 'sess_1',
      from: 1,
      to: 10,
      summary: 'Chose blue/green.\nPort 8443.',
    })
    await hooks.flush?.({ sessionId: 'sess_1', from: 1, to: 20, messages: [] })
    const notes = await sessionNotes(handle.root)
    expect(notes).toHaveLength(1)
    const text = await fsp.readFile(notes[0] ?? '', 'utf8')
    expect(text).toContain('session_id: sess_1')
    expect(text).toContain('project: "[[Home]]"')
    expect(text).toContain('Turns 1-10 of session sess_1 were summarized for the model')
    // The summary is model output over tool text: it is never copied into the user's notes.
    expect(text).not.toContain('Chose blue/green')
    expect(text).toContain('Turns 1-20 are being summarized')
  })

  it('reuses the note for the same session across hook sets', async () => {
    const { handle, writer } = await brain()
    const notes = createSessionNotes({ brain: handle, writer })
    await notes.hooksFor(session).flush?.({ sessionId: 'sess_1', from: 1, to: 5, messages: [] })
    await notes.hooksFor(session).flush?.({ sessionId: 'sess_1', from: 1, to: 9, messages: [] })
    expect(await sessionNotes(handle.root)).toHaveLength(1)
  })

  it('writes nothing to a read-only brain and does not throw', async () => {
    const { handle } = await brain()
    const readOnly = { ...handle, readOnly: true as const }
    const writer = createNoteWriter({ brain: readOnly, clock })
    const hooks = createSessionNotes({ brain: readOnly, writer }).hooksFor(session)
    await expect(
      hooks.flush?.({ sessionId: 'sess_1', from: 1, to: 5, messages: [] }),
    ).resolves.toBeUndefined()
    expect(await sessionNotes(handle.root)).toHaveLength(0)
  })
})
