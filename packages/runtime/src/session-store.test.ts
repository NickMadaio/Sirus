import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { createFixedClock, createSequentialIdGen, type TurnEvent } from '@sirus/contracts'
import { createSessionStore } from './session-store.js'
import { tempDir } from './testing/harness.js'

function store(move?: (from: string, to: string) => Promise<void>) {
  const root = tempDir('sessions')
  const dir = join(root, 'sessions')
  return {
    dir,
    trash: join(root, 'trash', 'sessions'),
    store: createSessionStore({
      dir,
      trashDir: join(root, 'trash', 'sessions'),
      ...(move === undefined ? {} : { move }),
      clock: createFixedClock(Date.parse('2026-12-09T10:00:00.000Z'), 1000),
      idGen: createSequentialIdGen(),
    }),
  }
}

const event: TurnEvent = {
  turnId: 't1',
  seq: 0,
  ts: '2026-12-09T10:00:00.000Z',
  type: 'progress.note',
  text: 'hello',
}

describe('session store', () => {
  it('creates in General, updates, lists newest first and counts projects', async () => {
    const { store: s, dir } = store()
    const a = await s.create()
    const b = await s.create({ title: 'Second', projectId: 'Home' })
    expect(a).toMatchObject({ projectId: 'general', title: 'New chat', turnIds: [] })
    await s.update(a.id, { title: 'Renamed' })
    expect((await s.list()).map((r) => r.id)).toEqual([a.id, b.id])
    expect(await s.listProjects()).toEqual([
      { id: 'general', name: 'general', sessionCount: 1 },
      { id: 'Home', name: 'Home', sessionCount: 1 },
    ])
    expect(readdirSync(dir).filter((n) => n.endsWith('.tmp'))).toEqual([])
  })

  it('appends events, commits turns once, and skips damaged lines', async () => {
    const { store: s, dir } = store()
    const r = await s.create()
    await s.appendEvents(r.id, [event, { ...event, seq: 1 }])
    await s.appendEvents(r.id, [])
    const { appendFile } = await import('node:fs/promises')
    await appendFile(join(dir, `${r.id}.events.jsonl`), 'not json\n{"type":"nope"}\n')
    await s.commitTurn(r.id, 't1', [{ role: 'user', content: 'hi' }])
    const saved = await s.commitTurn(r.id, 't1', [{ role: 'user', content: 'hi' }])
    expect(saved.turnIds).toEqual(['t1'])
    const got = await s.get(r.id)
    expect(got.events).toHaveLength(2)
    expect(got.session.history).toHaveLength(1)
  })

  it('remembers the last prompt size with the history, and clears it when none is given', async () => {
    const { store: s } = store()
    const r = await s.create()
    const history = [{ role: 'user' as const, content: 'hi' }]
    const first = await s.commitTurn(r.id, 't1', history, {
      lastPrompt: { tokens: 321, messageCount: 1 },
      crumbNonce: 'nonce-0001',
    })
    expect(first.lastPrompt).toEqual({ tokens: 321, messageCount: 1 })
    expect(first.crumbNonce).toBe('nonce-0001')
    expect((await s.read(r.id)).lastPrompt).toEqual({ tokens: 321, messageCount: 1 })
    const second = await s.commitTurn(r.id, 't2', history)
    expect(second.lastPrompt).toBeUndefined()
    expect(second.crumbNonce).toBe('nonce-0001')
  })

  it('rejects unknown and unsafe ids', async () => {
    const { store: s } = store()
    await expect(s.read('nope')).rejects.toThrow('No session')
    await expect(s.read('../x')).rejects.toThrow('not a session id')
    await expect(s.appendEvents('a/b', [event])).rejects.toThrow('not a session id')
    expect(await s.list()).toEqual([])
  })

  it('moves a session and its events into a timestamped trash folder', async () => {
    const { store: s, dir, trash } = store()
    const keep = await s.create()
    const gone = await s.create({ title: 'Old', projectId: 'Home' })
    await s.appendEvents(gone.id, [event])
    const result = await s.remove(gone.id)
    expect(result.id).toBe(gone.id)
    expect((await s.list()).map((r) => r.id)).toEqual([keep.id])
    expect(await s.listProjects()).toEqual([{ id: 'general', name: 'general', sessionCount: 1 }])
    await expect(s.read(gone.id)).rejects.toThrow('No session')
    const [folder] = readdirSync(trash)
    expect(folder).toMatch(/^2026-12-09T10-00-0\d-\d{3}Z-/)
    expect(folder).toContain(gone.id)
    expect(readdirSync(join(trash, folder ?? '')).sort()).toEqual([
      `${gone.id}.events.jsonl`,
      `${gone.id}.json`,
    ])
    expect(existsSync(join(dir, `${gone.id}.json`))).toBe(false)
  })

  it('trashes a session that has no events yet, and refuses unknown or unsafe ids', async () => {
    const { store: s } = store()
    const r = await s.create()
    await s.remove(r.id)
    await expect(s.remove(r.id)).rejects.toThrow('No session')
    await expect(s.remove('../x')).rejects.toThrow('not a session id')
  })

  it('rejects ids that start with a dot or dash, including . and ..', async () => {
    const { store: s } = store()
    for (const bad of ['.', '..', '.hidden', '-x']) {
      await expect(s.read(bad)).rejects.toThrow('not a session id')
      await expect(s.remove(bad)).rejects.toThrow('not a session id')
    }
  })

  it('puts the record back when the events cannot be moved', async () => {
    const { rename } = await import('node:fs/promises')
    const {
      store: s,
      dir,
      trash,
    } = store(async (from, to) => {
      if (from.endsWith('.events.jsonl')) throw new Error('disk full')
      await rename(from, to)
    })
    const r = await s.create()
    await s.appendEvents(r.id, [event])
    await expect(s.remove(r.id)).rejects.toThrow('disk full')
    expect(existsSync(join(dir, `${r.id}.json`))).toBe(true)
    expect(existsSync(join(dir, `${r.id}.events.jsonl`))).toBe(true)
    const folders = readdirSync(trash)
    const leftovers = folders.flatMap((f) => readdirSync(join(trash, f)))
    expect(leftovers).toEqual([])
    expect((await s.list()).map((x) => x.id)).toEqual([r.id])
  })
})
