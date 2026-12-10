/* eslint-disable @typescript-eslint/no-non-null-assertion, @typescript-eslint/prefer-promise-reject-errors, @typescript-eslint/require-await -- tests poke at partial doubles */
import { AppApiError, type AppClient, type SessionSummary } from '@sirus/app-api'
import { describe, expect, it, vi } from 'vitest'
import { createMockCore } from '../mock/mock-core.js'
import { createStore, deriveProjects, saveErrorMessage, upsertSession } from './store.js'

const flush = async (times = 40): Promise<void> => {
  for (let i = 0; i < times; i += 1) await new Promise((resolve) => setTimeout(resolve, 0))
}

const make = (extra: Partial<AppClient> = {}) =>
  createStore({ ...createMockCore({ speed: Infinity }), ...extra })

const s = (
  id: string,
  projectId: string,
  state: SessionSummary['state'],
  at = '2026-12-09T10:00:00.000Z',
): SessionSummary => ({
  id,
  title: id,
  projectId,
  state,
  updatedAt: at,
})

describe('helpers', () => {
  it('upserts and sorts newest first', () => {
    const list = [s('a', 'p', 'idle', '2026-12-09T09:00:00.000Z')]
    const added = upsertSession(list, s('b', 'p', 'idle'))
    expect(added.map((x) => x.id)).toEqual(['b', 'a'])
    expect(
      upsertSession(added, s('a', 'p', 'done', '2026-12-09T11:00:00.000Z')).map((x) => x.id),
    ).toEqual(['a', 'b'])
  })

  it('derives live project counts', () => {
    const rows = deriveProjects(
      [{ id: 'p', name: 'P', sessionCount: 0, needsYou: 0, folder: '/demo/p', kind: 'folder' }],
      [s('a', 'p', 'waiting_approval'), s('b', 'p', 'done'), s('c', 'q', 'idle')],
    )
    expect(rows[0]).toMatchObject({ sessionCount: 2, needsYou: 1 })
  })
})

describe('store: first-run status', () => {
  it('loads it with everything else, and refreshes it on its own', async () => {
    const mock = createMockCore({ speed: Infinity, setup: 'fresh' })
    const store = createStore(mock)
    expect(store.setup.value).toBeNull()
    await store.refresh()
    expect(store.setup.value?.firstRunNeeded).toBe(true)
    await mock.setup.finish()
    await store.refreshSetup()
    expect(store.setup.value?.firstRunNeeded).toBe(false)
  })

  it('leaves setup out of the way when the core cannot say', async () => {
    const mock = createMockCore({ speed: Infinity })
    const store = createStore({
      ...mock,
      setup: { ...mock.setup, status: () => Promise.reject(new Error('older core')) },
    })
    await store.refresh()
    expect(store.setup.value).toBeNull()
    expect(store.error.value).toBeNull()
    expect(store.projects.value.length).toBeGreaterThan(0)
    await store.refreshSetup()
    expect(store.setup.value).toBeNull()
  })
})

describe('store', () => {
  it('refreshes everything from the client', async () => {
    const store = make()
    await store.refresh()
    expect(store.projects.value).toHaveLength(3)
    expect(store.sessions.value.length).toBeGreaterThan(1)
    expect(store.models.value.length).toBeGreaterThan(0)
    expect(store.settings.value?.shortcut).toBe('Control+Option+Space')
    expect(store.projectRows.value.find((p) => p.id === 'p_research')?.sessionCount).toBe(1)
    expect(store.error.value).toBeNull()
  })

  it('opens a session by replaying its events', async () => {
    const store = make()
    await store.openSession('s_seed_2')
    expect(store.selectedId.value).toBe('s_seed_2')
    const thread = store.threads.value.get('s_seed_2')
    expect(thread).toHaveLength(1)
    expect(thread?.[0]?.state).toBe('done')
  })

  it('runs a live turn end to end through the stream', async () => {
    const store = make()
    await store.refresh()
    const close = store.connect()
    const created = await store.newSession('p_code')
    expect(created?.projectId).toBe('p_code')
    await store.send(created?.id ?? '', { text: 'research things', skill: 'research' })
    await flush()
    const id = created?.id ?? ''
    const turn = store.threads.value.get(id)?.[0]
    expect(turn?.pending?.kind).toBe('approval')
    expect(store.needsYouSessions.value.map((x) => x.id)).toContain(id)
    await store.answer(turn?.turnId ?? '', {
      askId: 'ask_1',
      kind: 'approval',
      decision: 'approve_all',
    })
    await flush()
    expect(store.threads.value.get(id)?.[0]?.state).toBe('done')
    expect(store.connection.value).toBe('open')
    close()
    expect(store.connection.value).toBe('closed')
  })

  it('cancels a running turn', async () => {
    const store = make()
    await store.refresh()
    store.connect()
    const created = await store.newSession()
    await store.send(created?.id ?? '', { text: 'research', skill: 'research' })
    await flush()
    const turn = store.threads.value.get(created?.id ?? '')?.[0]
    await store.cancel(turn?.turnId ?? '')
    await flush()
    expect(store.threads.value.get(created?.id ?? '')?.[0]?.state).toBe('cancelled')
  })

  it('moves a session to another project', async () => {
    const store = make()
    await store.refresh()
    await store.moveSession('s_seed_3', 'p_code')
    expect(store.sessions.value.find((x) => x.id === 's_seed_3')?.projectId).toBe('p_code')
  })

  it('saves settings', async () => {
    const store = make()
    await store.refresh()
    await store.saveSettings({ ...store.settings.value!, orchestrator: true })
    expect(store.settings.value?.orchestrator).toBe(true)
  })

  it('patches one setting on top of what the core has, not on a stale copy', async () => {
    const core = createMockCore({ speed: Infinity })
    const store = createStore(core)
    await store.refresh()
    // Settings changed elsewhere after this store loaded its copy.
    await core.putSettings({ ...(await core.settings()), defaultModel: 'elsewhere:1b' })
    expect(await store.patchSettings({ orchestrator: false })).toBeNull()
    expect(store.settings.value).toMatchObject({
      orchestrator: false,
      defaultModel: 'elsewhere:1b',
    })
  })

  it('says why settings could not be saved, without touching the chat error', async () => {
    const store = make({
      putSettings: () => Promise.reject(new AppApiError('conflict', 'busy', 409)),
    })
    await store.refresh()
    const message = await store.saveSettings({ ...store.settings.value!, orchestrator: true })
    expect(message).toMatch(/still running/)
    expect(store.error.value).toBeNull()
    expect(saveErrorMessage(new AppApiError('x', 'Bad shortcut', 400))).toBe('Bad shortcut')
    expect(saveErrorMessage('odd')).toBe('Something went wrong')
  })

  it('surfaces errors and clears them on the next success', async () => {
    const store = make({
      startTurn: () => Promise.reject(new AppApiError('turn_running', 'Busy', 409)),
    })
    await store.refresh()
    await store.send('s_seed_3', { text: 'x' })
    expect(store.error.value).toBe('Busy')
    await store.refresh()
    expect(store.error.value).toBeNull()
    const odd = make({ cancel: () => Promise.reject(new Error('plain')) })
    await odd.cancel('t')
    expect(odd.error.value).toBe('plain')
    const weird = make({ cancel: () => Promise.reject('x') })
    await weird.cancel('t')
    expect(weird.error.value).toBe('Something went wrong')
  })

  it('starts a draft without creating anything, and remembers the project', async () => {
    const store = make()
    await store.refresh()
    const before = store.sessions.value.length
    await store.openSession('s_seed_3')
    store.startDraft()
    store.startDraft('p_code')
    store.startDraft('p_code')
    expect(store.selectedId.value).toBeNull()
    expect(store.draftProjectId.value).toBe('p_code')
    expect(store.sessions.value).toHaveLength(before)
    const created = await store.newSession('p_code')
    expect(created?.projectId).toBe('p_code')
    expect(store.draftProjectId.value).toBeNull()
  })

  it('returns null from newSession when creation fails', async () => {
    const store = make({ createSession: () => Promise.reject(new Error('no')) })
    expect(await store.newSession()).toBeNull()
    expect(store.error.value).toBe('no')
  })

  it('reuses one in-flight creation for quick repeated calls', async () => {
    const core = createMockCore({ speed: Infinity })
    const createSession = vi.fn((...args: Parameters<AppClient['createSession']>) =>
      core.createSession(...args),
    )
    const store = make({ createSession })
    await store.refresh()
    const [a, b] = await Promise.all([store.newSession(), store.newSession()])
    expect(createSession).toHaveBeenCalledTimes(1)
    expect(a?.id).toBe(b?.id)
    await store.newSession()
    expect(createSession).toHaveBeenCalledTimes(2)
  })

  it('lets a draft started during creation win the selection', async () => {
    const store = make()
    await store.refresh()
    const pending = store.newSession()
    store.startDraft('p_code')
    const created = await pending
    expect(created).not.toBeNull()
    expect(store.selectedId.value).toBeNull()
    expect(store.draftProjectId.value).toBe('p_code')
  })

  it('send reports whether it worked', async () => {
    const store = make({
      startTurn: () => Promise.reject(new AppApiError('turn_running', 'Busy', 409)),
    })
    expect(await store.send('s_seed_3', { text: 'x' })).toBe(false)
    expect(await make().send('s_seed_3', { text: 'x' })).toBe(true)
  })

  it('reloads after the stream reconnects', async () => {
    let status: ((s: 'reconnecting' | 'open') => void) | undefined
    const core = createMockCore({ speed: Infinity })
    const refresh = vi.fn(() => core.sessions())
    const store = createStore({
      ...core,
      sessions: refresh,
      stream: (_t, _s, handlers) => {
        status = handlers?.onStatus
        return () => undefined
      },
    })
    await store.openSession('s_seed_2')
    store.connect()
    status?.('reconnecting')
    expect(store.connection.value).toBe('reconnecting')
    const before = refresh.mock.calls.length
    status?.('open')
    await flush(5)
    expect(refresh.mock.calls.length).toBe(before + 1)
  })

  it('fetches projects when a session lands in an unknown one', async () => {
    let onSession: ((s: SessionSummary) => void) | undefined
    const core = createMockCore({ speed: Infinity })
    const store = createStore({
      ...core,
      stream: (_t, session) => {
        onSession = session
        return () => undefined
      },
    })
    await store.refresh()
    store.connect()
    onSession?.(s('new', 'p_unknown', 'idle'))
    expect(store.sessions.value.some((x) => x.id === 'new')).toBe(true)
    onSession?.(s('known', 'p_code', 'idle'))
    await flush(3)
  })

  it('buffers live events that arrive while history loads', async () => {
    const core = createMockCore({ speed: Infinity })
    let onTurn: Parameters<AppClient['stream']>[0] | undefined
    const detail = await core.session('s_seed_2')
    const store = createStore({
      ...core,
      session: async () => {
        // A live event lands mid-load: a duplicate of one already in the history.
        const last = detail.events.at(-1)
        if (last) onTurn?.({ sessionId: 's_seed_2', event: last })
        return detail
      },
      stream: (turn) => {
        onTurn = turn
        return () => undefined
      },
    })
    store.connect()
    onTurn?.({ sessionId: 'unloaded', event: detail.events[0] as never })
    await store.openSession('s_seed_2')
    expect(store.threads.value.get('s_seed_2')?.[0]?.state).toBe('done')
    expect(store.threads.value.has('unloaded')).toBe(false)
  })
})

describe('immutability', () => {
  it('is immutable: a thread update replaces the map', async () => {
    const store = make()
    const before = store.threads.value
    await store.openSession('s_seed_2')
    expect(store.threads.value).not.toBe(before)
  })
})

describe('store: projects', () => {
  const project = (id: string, name = id) => ({
    id,
    name,
    sessionCount: 0,
    needsYou: 0,
    folder: `/x/${id}`,
    kind: 'folder' as const,
  })

  it('creates, renames and removes through the client and keeps General first', async () => {
    const store = make()
    await store.refresh()
    const made = await store.createProject({ mode: 'create', name: 'Fresh' })
    expect(made.ok).toBe(true)
    const id = made.ok ? made.project?.id : undefined
    expect(store.projectRows.value[0]?.kind).toBe('general')
    expect(store.projectRows.value.filter((x) => x.name === 'Fresh')).toHaveLength(1)
    await store.renameProject(id!, 'Fresher')
    expect(store.projectRows.value.some((x) => x.name === 'Fresher')).toBe(true)
    const gone = await store.removeProject(id!)
    expect(gone.ok).toBe(true)
    expect(store.projectRows.value.some((x) => x.id === id)).toBe(false)
  })

  it('returns the failure as a message and leaves the shared error alone', async () => {
    const store = make({
      createProject: () => Promise.reject(new AppApiError('validation', 'Name is taken.', 422)),
      removeProject: () => Promise.reject(new AppApiError('conflict', 'busy', 409)),
    })
    expect(await store.createProject({ mode: 'create', name: 'x' })).toEqual({
      ok: false,
      message: 'Name is taken.',
    })
    expect(await store.removeProject('p')).toEqual({
      ok: false,
      message: 'A chat in this project is still running.',
    })
    expect(store.error.value).toBeNull()
  })

  it('applies project events once, even when the response arrives too', async () => {
    let handlers: Parameters<AppClient['stream']>[2]
    const store = make({
      createProject: () => Promise.resolve(project('new')),
      stream: (_t, _s, h) => {
        handlers = h
        return () => undefined
      },
    })
    await store.refresh()
    store.connect()
    handlers?.onProjectChanged?.(project('new'))
    await store.createProject({ mode: 'create', name: 'new' })
    expect(store.projectRows.value.filter((x) => x.id === 'new')).toHaveLength(1)
    handlers?.onProjectChanged?.(project('new', 'Renamed elsewhere'))
    expect(store.projectRows.value.find((x) => x.id === 'new')?.name).toBe('Renamed elsewhere')
  })

  it('moves the chats of a removed project to General and clears a draft aimed at it', async () => {
    let handlers: Parameters<AppClient['stream']>[2]
    const store = make({
      stream: (_t, _s, h) => {
        handlers = h
        return () => undefined
      },
    })
    await store.refresh()
    store.connect()
    const victim = store.sessions.value.find((x) => x.projectId !== 'general')!
    store.startDraft(victim.projectId)
    handlers?.onProjectRemoved?.(victim.projectId)
    expect(store.sessions.value.find((x) => x.id === victim.id)?.projectId).toBe('general')
    expect(store.projectRows.value.some((x) => x.id === victim.projectId)).toBe(false)
    expect(store.draftProjectId.value).toBeNull()
  })
})

describe('the web downloads', () => {
  it('asks the core where the browser and search tools stand', async () => {
    const store = make()
    expect(store.browser.value).toBeNull()
    await store.refreshWeb()
    expect(store.browser.value).toMatchObject({ status: 'missing', enabled: false })
    expect(store.searchTools.value).toMatchObject({ status: 'missing', enabled: true })
  })

  it('keeps what it knew when the core cannot say', async () => {
    const store = make({
      browser: { info: () => Promise.reject(new Error('down')) } as never,
    })
    await store.refreshWeb()
    expect(store.browser.value).toBeNull()
    expect(store.searchTools.value).not.toBeNull()
  })

  it('follows the status events on the stream', async () => {
    const core = createMockCore({ speed: Infinity })
    const store = createStore(core)
    const close = store.connect()
    await store.saveSettings({ ...(await core.settings()), browser: { enabled: true } })
    await core.browser.install()
    await flush(5)
    expect(store.browser.value?.status).toBe('downloading')
    await core.searchTools.install()
    await flush(5)
    expect(store.searchTools.value?.status).toBe('downloading')
    close()
  })

  it('refreshes after a save, so "turned on" follows what was saved', async () => {
    const core = createMockCore({ speed: Infinity })
    const store = createStore(core)
    await store.saveSettings({ ...(await core.settings()), browser: { enabled: true } })
    await flush(5)
    expect(store.browser.value?.enabled).toBe(true)
  })
})
