import { promises as fsp } from 'node:fs'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { detectConflictCopy } from './conflict-copies.js'
import { contentHash } from './fs-util.js'
import { acquireLock, isStale, lockFileName } from './locks.js'
import { createNoteWriter } from './note-writer.js'
import { cleanupTemp, fixedClock, makeBrain, tempDir } from './test-helpers.js'

afterEach(cleanupTemp)

async function setup() {
  const base = await tempDir()
  const brain = await makeBrain(base)
  return { brain, writer: createNoteWriter({ brain, clock: fixedClock, host: 'h1' }) }
}

describe('note writer', () => {
  it('creates, then refuses to create over an existing note', async () => {
    const { writer } = await setup()
    expect((await writer.write('Inbox/a.md', 'one', null)).ok).toBe(true)
    expect(await writer.write('Inbox/a.md', 'two', null)).toMatchObject({
      ok: false,
      reason: 'exists',
    })
  })

  it('a stale hash is a conflict and nothing is written', async () => {
    const { brain, writer } = await setup()
    await writer.write('Inbox/a.md', 'v1', null)
    const snap = await writer.read('Inbox/a.md')
    await fsp.writeFile(path.join(brain.root, 'Inbox/a.md'), 'edited by the user')
    const result = await writer.write('Inbox/a.md', 'v2', snap?.hash ?? '')
    expect(result).toMatchObject({ ok: false, reason: 'conflict' })
    expect(await fsp.readFile(path.join(brain.root, 'Inbox/a.md'), 'utf8')).toBe(
      'edited by the user',
    )
  })

  it('the hash ignores CRLF vs LF', async () => {
    const { brain, writer } = await setup()
    await fsp.writeFile(path.join(brain.root, 'Inbox/c.md'), 'a\r\nb\r\n')
    const hash = contentHash('a\nb\n')
    expect((await writer.write('Inbox/c.md', 'new', hash)).ok).toBe(true)
  })

  it('leaves no temp files behind', async () => {
    const { brain, writer } = await setup()
    await writer.write('Inbox/a.md', 'x', null)
    expect(
      (await fsp.readdir(path.join(brain.root, 'Inbox'))).filter((n) => n.endsWith('.tmp')),
    ).toEqual([])
  })

  it('trashes instead of deleting, with a date, and never collides', async () => {
    const { brain, writer } = await setup()
    await writer.write('Inbox/a.md', 'precious', null)
    const first = await writer.trash('Inbox/a.md')
    await writer.write('Inbox/a.md', 'again', null)
    const second = await writer.trash('Inbox/a.md')
    expect(first.ok && first.trashedTo).toMatch(/^\.brain\/trash\/2026-12-09\/Inbox__a\.md$/)
    expect(second.ok && second.trashedTo).toMatch(/Inbox__a\.md\.1$/)
    if (!first.ok) throw new Error('trash failed')
    expect(await fsp.readFile(path.join(brain.root, first.trashedTo), 'utf8')).toBe('precious')
    await expect(fsp.stat(path.join(brain.root, 'Inbox/a.md'))).rejects.toThrow()
    expect(await writer.trash('Inbox/a.md')).toMatchObject({ ok: false, reason: 'missing' })
  })

  it('refuses paths outside the brain and into .brain', async () => {
    const { writer } = await setup()
    for (const bad of ['../x.md', '/etc/passwd', 'a/../../x.md', '.brain/brain.json', '']) {
      await expect(writer.write(bad, 'x', null)).rejects.toThrow(/outside the brain/)
    }
    await expect(writer.read('../x.md')).rejects.toThrow(/outside/)
  })

  it('refuses a symlink that leaves the brain', async () => {
    const { brain, writer } = await setup()
    const outside = await tempDir()
    await fsp.symlink(outside, path.join(brain.root, 'Inbox', 'link'))
    await expect(writer.write('Inbox/link/x.md', 'x', null)).rejects.toThrow(/outside/)
  })

  it('a read-only brain refuses every write', async () => {
    const { brain } = await setup()
    const writer = createNoteWriter({
      brain: { ...brain, readOnly: true, readOnlyReason: 'folder-read-only' },
    })
    expect(await writer.write('Inbox/a.md', 'x', null)).toMatchObject({
      ok: false,
      reason: 'read-only',
    })
    expect(await writer.trash('Inbox/a.md')).toMatchObject({ ok: false, reason: 'read-only' })
  })

  it('never writes into sync conflict copies', async () => {
    const { brain, writer } = await setup()
    await writer.write('Inbox/Plan.md', 'orig', null)
    for (const name of [
      'Plan 2.md',
      'Plan (1).md',
      "Plan (Al's conflicted copy 2026-01-01).md",
      'Plan.sync-conflict-20260101-ABC.md',
    ]) {
      expect(await writer.write(`Inbox/${name}`, 'x', null)).toMatchObject({
        ok: false,
        reason: 'conflict-copy',
      })
      await expect(fsp.stat(path.join(brain.root, 'Inbox', name))).rejects.toThrow()
    }
    // "Chapter 2.md" has no original beside it, so it is an ordinary note.
    expect((await writer.write('Inbox/Chapter 2.md', 'x', null)).ok).toBe(true)
    expect(await detectConflictCopy(path.join(brain.root, 'Inbox/Plan 2.md'))).toBe('numbered')
  })

  it('edits one section and leaves the rest byte-for-byte', async () => {
    const { writer } = await setup()
    const text = '---\nzeta: 1\nalpha: 2\n---\n# T\n\n## A\n\nold\n\n## B\n\nkeep  \n'
    await writer.write('Inbox/n.md', text, null)
    const result = await writer.editSection('Inbox/n.md', 'A', 'new')
    expect(result.ok && result.after).toBe(
      '---\nzeta: 1\nalpha: 2\n---\n# T\n\n## A\n\nnew\n\n## B\n\nkeep  \n',
    )
    expect(await writer.editSection('Inbox/n.md', 'Nope', 'x')).toMatchObject({
      ok: false,
      reason: 'missing-section',
    })
    const created = await writer.editSection('Inbox/n.md', 'Nope', 'x', { createIfMissing: true })
    expect(created.ok && created.after).toContain('## Nope\n\nx\n')
  })

  it('appends log lines in a block with author and time', async () => {
    const { writer } = await setup()
    await writer.appendLog('Inbox/log.md', 'first\nline')
    await writer.appendLog('Inbox/log.md', 'second')
    const snap = await writer.read('Inbox/log.md')
    expect(snap?.content).toMatch(
      /<!-- brain:log -->\n- 2026-12-09T10:00:\d\d\.\d+Z \[sirus\] first line\n- .* second\n<!-- \/brain:log -->/,
    )
  })
})

describe('locks', () => {
  it('records host, pid and ttl, and releases only its own lock', async () => {
    const base = await tempDir()
    const opts = { locksDir: base, note: 'a/b.md', host: 'h', pid: 7, clock: fixedClock }
    const lock = await acquireLock(opts)
    const file = path.join(base, lockFileName('a/b.md'))
    expect(JSON.parse(await fsp.readFile(file, 'utf8'))).toMatchObject({
      host: 'h',
      pid: 7,
      ttlMs: 10_000,
    })
    expect(await acquireLock({ ...opts, waitMs: 20 })).toBeNull()
    await lock?.release()
    await expect(fsp.stat(file)).rejects.toThrow()
  })

  it('recovers a stale lock (expired, other host, or garbage)', async () => {
    const base = await tempDir()
    const opts = {
      locksDir: base,
      note: 'n.md',
      host: 'h',
      pid: 1,
      clock: { now: () => Date.now() },
    }
    const file = path.join(base, lockFileName('n.md'))
    const write = (record: object | string) =>
      fsp.writeFile(file, typeof record === 'string' ? record : JSON.stringify(record))
    await write({ host: 'h', pid: 9, createdAt: Date.now() - 60_000, ttlMs: 10_000, token: 't' })
    expect(await acquireLock(opts)).not.toBeNull()
    await write({ host: 'other', pid: 9, createdAt: Date.now(), ttlMs: 10_000, token: 't' })
    expect(await acquireLock(opts)).not.toBeNull()
    await write('garbage')
    await fsp.utimes(file, new Date(Date.now() - 60_000), new Date(Date.now() - 60_000))
    expect(await acquireLock(opts)).not.toBeNull()
    expect(isStale(null, 'h', Date.now(), 1)).toBe(false)
  })

  it('hashes very long note names', () => {
    expect(lockFileName('x/'.repeat(100))).toMatch(/^[0-9a-f]{64}\.lock$/)
  })
})
