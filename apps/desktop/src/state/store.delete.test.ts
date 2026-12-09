/* eslint-disable @typescript-eslint/no-non-null-assertion -- tests poke at partial doubles */
import { AppApiError, type AppClient } from '@sirus/app-api'
import { describe, expect, it, vi } from 'vitest'
import { createMockCore } from '../mock/mock-core.js'
import { createStore } from './store.js'

const flush = async (times = 40): Promise<void> => {
  for (let i = 0; i < times; i += 1) await new Promise((resolve) => setTimeout(resolve, 0))
}

const make = (extra: Partial<AppClient> = {}) =>
  createStore({ ...createMockCore({ speed: Infinity }), ...extra })

async function startWaiting(store: ReturnType<typeof make>): Promise<string> {
  const created = await store.newSession()
  const id = created!.id
  await store.send(id, { text: 'research things', skill: 'research' })
  await flush()
  return id
}

describe('store: a chat deleted elsewhere', () => {
  it('drops it from the list and the open threads when the stream says so', async () => {
    let removed: ((id: string) => void) | undefined
    const store = make({
      stream: (_onEvent, _onSession, handlers) => {
        removed = handlers?.onSessionRemoved
        return () => undefined
      },
    })
    await store.refresh()
    await store.openSession('s_seed_1')
    store.connect()
    removed?.('s_seed_1')
    expect(store.sessions.value.some((s) => s.id === 's_seed_1')).toBe(false)
    expect(store.threads.value.has('s_seed_1')).toBe(false)
    expect(store.selectedId.value).toBeNull()
  })
})

describe('store: deleting a chat', () => {
  it('removes the chat and its thread, and leaves the others alone', async () => {
    const store = make()
    await store.refresh()
    await store.openSession('s_seed_1')
    const before = store.sessions.value
    expect(await store.deleteSession('s_seed_1')).toBe(true)
    expect(store.sessions.value.map((s) => s.id)).toEqual(
      before.filter((s) => s.id !== 's_seed_1').map((s) => s.id),
    )
    expect(store.sessions.value).not.toBe(before)
    expect(before.some((s) => s.id === 's_seed_1')).toBe(true)
    expect(store.threads.value.has('s_seed_1')).toBe(false)
    expect(store.error.value).toBeNull()
  })

  it('falls back to the draft when the selected chat is deleted', async () => {
    const store = make()
    await store.refresh()
    await store.openSession('s_seed_1')
    await store.deleteSession('s_seed_1')
    expect(store.selectedId.value).toBeNull()
    expect(store.draftProjectId.value).toBeNull()
  })

  it('keeps the selection when another chat is deleted', async () => {
    const store = make()
    await store.refresh()
    await store.openSession('s_seed_1')
    await store.deleteSession('s_seed_2')
    expect(store.selectedId.value).toBe('s_seed_1')
  })

  it('keeps the chat and says what happened when the core refuses', async () => {
    const store = make({
      deleteSession: () => Promise.reject(new AppApiError('conflict', 'Still running.', 409)),
    })
    await store.refresh()
    expect(await store.deleteSession('s_seed_1')).toBe(false)
    expect(store.error.value).toBe('Still running.')
    expect(store.sessions.value.some((s) => s.id === 's_seed_1')).toBe(true)
  })

  it('refuses a running chat without stopping it unless asked to', async () => {
    const store = make()
    await store.refresh()
    store.connect()
    const id = await startWaiting(store)
    expect(await store.deleteSession(id)).toBe(false)
    expect(store.error.value).toMatch(/still running/i)
    expect(store.sessions.value.some((s) => s.id === id)).toBe(true)
  })

  it('stops a running chat, then deletes it', async () => {
    const store = make()
    await store.refresh()
    store.connect()
    const id = await startWaiting(store)
    expect(await store.deleteSession(id, { stop: true })).toBe(true)
    expect(store.sessions.value.some((s) => s.id === id)).toBe(false)
    expect(store.selectedId.value).toBeNull()
  })

  it('stops a running chat that was never opened here', async () => {
    const mock = createMockCore({ speed: Infinity })
    const store = createStore(mock)
    await store.refresh()
    const made = await mock.createSession()
    await mock.startTurn(made.id, { text: 'research things', skill: 'research' })
    await flush()
    await store.refresh()
    expect(store.threads.value.has(made.id)).toBe(false)
    expect(await store.deleteSession(made.id, { stop: true })).toBe(true)
  })

  it('does not bring a chat back when a late update for it arrives', async () => {
    let onSession: Parameters<AppClient['stream']>[1] | undefined
    const store = make({
      stream: (_turn, session) => {
        onSession = session
        return () => undefined
      },
    })
    await store.refresh()
    store.connect()
    const gone = store.sessions.value.find((s) => s.id === 's_seed_2')!
    await store.deleteSession('s_seed_2')
    onSession?.(gone)
    expect(store.sessions.value.some((s) => s.id === 's_seed_2')).toBe(false)
  })

  it('reloads the project list so an emptied project goes away', async () => {
    const projects = vi.fn(() => Promise.resolve([]))
    const store = make({ projects })
    await store.refresh()
    projects.mockClear()
    await store.deleteSession('s_seed_2')
    await flush(2)
    expect(projects).toHaveBeenCalledTimes(1)
    expect(store.projects.value).toEqual([])
  })
})
