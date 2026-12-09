import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { createCoreProjects } from './core-projects.js'
import { GENERAL_PROJECT, type ProjectStore } from './project-store.js'
import type { SessionStore } from './session-store.js'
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

describe('removing a project beside a starting turn', () => {
  it('refuses while a chat of the project is claimed but not yet running', async () => {
    const t = await createTestCore({ script: ['hang'] })
    const made = await t.core.projects.create({
      mode: 'create',
      name: 'Racy',
      parent: tempDir('parent'),
    })
    const chat = await t.core.sessions.create({ projectId: made.id })
    const starting = t.core.startTurn(chat.id, { text: 'hello' })
    await expect(t.core.projects.remove(made.id)).rejects.toMatchObject({
      details: { conflict: true },
    })
    const turn = await starting
    t.core.cancel(turn.turnId)
    await turn.done
    await t.core.close()
  })

  it('treats a chat in a removed project id as General, never a ghost project', async () => {
    const t = await createTestCore({ script: [] })
    const sessions = join(t.dataDir, 'sessions')
    mkdirSync(sessions, { recursive: true })
    const stamp = '2026-12-09T10:00:00.000Z'
    writeFileSync(
      join(sessions, 'old_1.json'),
      JSON.stringify({
        id: 'old_1',
        title: 'x',
        projectId: 'proj_gone',
        createdAt: stamp,
        updatedAt: stamp,
        history: [],
        turnIds: [],
      }),
    )
    const projects = await t.core.projects.list()
    expect(projects.map((p) => [p.id, p.sessionCount])).toEqual([['general', 1]])
    expect(existsSync(join(t.dataDir, 'projects.json'))).toBe(false)
    await expect(t.core.sessions.create({ projectId: 'proj_gone' })).rejects.toThrow('No project')
  })
})

describe('a project whose folder is gone', () => {
  it('fails the turn with a clear message', async () => {
    const t = await createTestCore({ script: ['hang'] })
    const folder = tempDir('repo')
    const made = await t.core.projects.create({ mode: 'select', folder })
    const chat = await t.core.sessions.create({ projectId: made.id })
    rmSync(folder, { recursive: true })
    await expect(t.core.startTurn(chat.id, { text: 'hi' })).rejects.toThrow(
      `This project's folder is missing: ${folder}. Choose it again or remove the project.`,
    )
  })
})

describe('remove is all or nothing on the record', () => {
  const record = {
    id: 'proj_1',
    name: 'P',
    folder: '/p',
    kind: 'folder',
    createdAt: '2026-12-09T10:00:00.000Z',
  } as const
  const build = (failFor: string) => {
    const update = vi.fn((id: string) =>
      id === failFor ? Promise.reject(new Error('disk full')) : Promise.resolve({}),
    )
    const remove = vi.fn(() => Promise.resolve(record))
    const store = {
      list: () => Promise.resolve([{ id: 'a' }, { id: 'b' }, { id: 'c' }]),
      listProjects: () => Promise.resolve([]),
      update,
    } as unknown as SessionStore
    const projects = {
      list: () => Promise.resolve([record]),
      ensure: () => Promise.resolve(record),
      remove,
    } as unknown as ProjectStore
    const emitSession = vi.fn()
    const emit = vi.fn()
    const core = createCoreProjects({
      store,
      projects,
      busy: () => false,
      claim: () => () => undefined,
      emit,
      emitSession,
    })
    return { core, update, remove, emit, emitSession }
  }

  it('moves every chat it can, keeps the record, and says which failed', async () => {
    const { core, update, remove, emit, emitSession } = build('b')
    await expect(core.remove('proj_1')).rejects.toThrow(/1 of 3 chats/)
    expect(update).toHaveBeenCalledTimes(3)
    expect(update).toHaveBeenCalledWith('a', { projectId: GENERAL_PROJECT })
    expect(emitSession).toHaveBeenCalledTimes(2)
    expect(remove).not.toHaveBeenCalled()
    expect(emit).not.toHaveBeenCalled()
  })

  it('deletes the record last, once every chat moved', async () => {
    const { core, remove, emit } = build('none')
    await core.remove('proj_1')
    expect(remove).toHaveBeenCalledWith('proj_1')
    expect(emit).toHaveBeenCalledWith({ type: 'project.removed', projectId: 'proj_1' })
  })
})
