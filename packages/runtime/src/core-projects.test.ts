import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { createTestCore, tempDir } from './testing/harness.js'
import type { CoreEvent } from './turn-types.js'

async function setup() {
  const t = await createTestCore({ script: [] })
  const heard: CoreEvent[] = []
  t.core.subscribe((event) => heard.push(event))
  return { t, heard, parent: tempDir('parent') }
}

describe('core projects', () => {
  it('lists General first, with its folder and counts', async () => {
    const { t } = await setup()
    const [general] = await t.core.projects.list()
    expect(general).toMatchObject({
      id: 'general',
      name: 'General',
      kind: 'general',
      folder: t.workspace,
      sessionCount: 0,
    })
    await t.core.sessions.create()
    expect((await t.core.sessions.listProjects())[0]?.sessionCount).toBe(1)
  })

  it('creates, selects and renames, and says so on the stream', async () => {
    const { t, heard, parent } = await setup()
    const made = await t.core.projects.create({ mode: 'create', name: 'Site', parent })
    const picked = tempDir('repo')
    const adopted = await t.core.projects.create({ mode: 'select', folder: picked, name: 'Repo' })
    const renamed = await t.core.projects.rename(made.id, 'Website')
    expect(renamed).toMatchObject({ name: 'Website', folder: made.folder, sessionCount: 0 })
    expect(adopted.folder).toBe(picked)
    expect(heard.filter((e) => e.type === 'project').map((e) => e.project.name)).toEqual([
      'Site',
      'Repo',
      'Website',
    ])
  })

  it('rejects bad input with a validation error', async () => {
    const { t } = await setup()
    await expect(t.core.projects.create({ mode: 'create', name: 'a/b' })).rejects.toThrow()
    await expect(t.core.projects.create({ mode: 'bogus' } as unknown as never)).rejects.toThrow()
    await expect(t.core.projects.rename('general', 'x')).rejects.toThrow('keeps its name')
    await expect(t.core.projects.rename('nope', 'x')).rejects.toThrow('No project')
  })

  it('removes only the record: chats move to General, the folder stays, and it is announced', async () => {
    const { t, heard, parent } = await setup()
    const made = await t.core.projects.create({ mode: 'create', name: 'Site', parent })
    writeFileSync(join(made.folder, 'keep.txt'), 'mine')
    const chat = await t.core.sessions.create({ projectId: made.id })
    await t.core.projects.remove(made.id)
    expect(readFileSync(join(made.folder, 'keep.txt'), 'utf8')).toBe('mine')
    expect((await t.core.projects.list()).map((p) => p.id)).toEqual(['general'])
    expect((await t.core.sessions.get(chat.id)).session.projectId).toBe('general')
    expect(heard).toContainEqual({ type: 'project.removed', projectId: made.id })
    await expect(t.core.projects.remove('general')).rejects.toThrow('cannot be removed')
    await expect(t.core.projects.remove(made.id)).rejects.toThrow('No project')
  })

  it('refuses to remove a project while a chat in it is running', async () => {
    const t = await createTestCore({ script: ['hang'] })
    const made = await t.core.projects.create({
      mode: 'create',
      name: 'Busy',
      parent: tempDir('parent'),
    })
    const chat = await t.core.sessions.create({ projectId: made.id })
    const turn = await t.core.startTurn(chat.id, { text: 'hello' })
    await expect(t.core.projects.remove(made.id)).rejects.toMatchObject({
      details: { conflict: true },
    })
    t.core.cancel(turn.turnId)
    await turn.done
    await t.core.close()
  })
})

describe('migration of chats from before projects had folders', () => {
  it('gives each old project name a record that works in General, once', async () => {
    const t = await createTestCore({ script: [] })
    const sessions = join(t.dataDir, 'sessions')
    mkdirSync(sessions, { recursive: true })
    const stamp = '2026-12-09T10:00:00.000Z'
    for (const [id, projectId] of [
      ['old_1', 'Inbox'],
      ['old_2', 'Research'],
      ['old_3', 'Inbox'],
    ]) {
      writeFileSync(
        join(sessions, `${id}.json`),
        JSON.stringify({
          id,
          title: id,
          projectId,
          createdAt: stamp,
          updatedAt: stamp,
          history: [],
          turnIds: [],
        }),
      )
    }
    const projects = await t.core.projects.list()
    expect(projects.map((p) => [p.id, p.name, p.kind, p.folder, p.sessionCount])).toEqual([
      ['general', 'General', 'general', t.workspace, 0],
      ['Inbox', 'Inbox', 'folder', t.workspace, 2],
      ['Research', 'Research', 'folder', t.workspace, 1],
    ])
    expect((await t.core.projects.list()).map((p) => p.id)).toEqual([
      'general',
      'Inbox',
      'Research',
    ])
    expect(existsSync(join(t.dataDir, 'projects.json'))).toBe(true)
    // Those chats may start another one in the same old project, and it works in General.
    expect((await t.core.sessions.create({ projectId: 'Inbox' })).projectId).toBe('Inbox')
  })
})
