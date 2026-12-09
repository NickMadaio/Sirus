import { signal } from '@preact/signals'
import type { SessionSummary, Settings } from '@sirus/app-api'
import { describe, expect, it, vi } from 'vitest'
import { ensureNotifyPermission, startNotifier, type NotifyHooks } from './notifier.js'

const session = (
  id: string,
  state: SessionSummary['state'],
  title = 'Fix tests',
): SessionSummary => ({
  id,
  title,
  projectId: 'p',
  updatedAt: '2026-12-09T10:00:00.000Z',
  state,
})

const settingsOf = (notifications?: boolean, titles?: boolean): Settings => ({
  runtime: { kind: 'ollama', baseUrl: 'http://127.0.0.1:11434' },
  orchestrator: false,
  search: { ddgs: true },
  shortcut: 'Control+Option+Space',
  workspaceRoots: [],
  ...(notifications === undefined ? {} : { notifications }),
  ...(titles === undefined ? {} : { notificationTitles: titles }),
})

function fakeHooks(overrides: Partial<NotifyHooks> = {}) {
  const shown: { title: string; body: string; sessionId: string }[] = []
  let opener: ((id: string) => void) | undefined
  const hooks: NotifyHooks = {
    permission: vi.fn(() => Promise.resolve('granted' as const)),
    requestPermission: vi.fn(() => Promise.resolve('granted' as const)),
    appFocused: vi.fn(() => Promise.resolve(false)),
    show: vi.fn((notice: { title: string; body: string; sessionId: string }) => {
      shown.push(notice)
      return Promise.resolve()
    }),
    onOpenSession: (handler) => {
      opener = handler
    },
    ...overrides,
  }
  return { hooks, shown, open: (id: string) => opener?.(id) }
}

const flush = async (): Promise<void> => {
  for (let i = 0; i < 5; i += 1) await Promise.resolve()
}

function start(
  initial: SessionSummary[],
  settings: Settings | null,
  overrides?: Partial<NotifyHooks>,
) {
  const sessions = signal<readonly SessionSummary[]>(initial)
  const settingsSignal = signal<Settings | null>(settings)
  const fake = fakeHooks(overrides)
  const openSession = vi.fn()
  const stop = startNotifier({ sessions, settings: settingsSignal, hooks: fake.hooks, openSession })
  return { sessions, settings: settingsSignal, openSession, stop, ...fake }
}

describe('startNotifier', () => {
  it('notifies when a chat needs the user and SIRUS is not in front', async () => {
    const t = start([session('a', 'working')], settingsOf())
    t.sessions.value = [session('a', 'waiting_approval')]
    await flush()
    expect(t.shown).toEqual([{ title: 'SIRUS', body: 'A chat needs your OK.', sessionId: 'a' }])
    t.stop()
  })

  it('stays quiet when a SIRUS window is focused', async () => {
    const t = start([session('a', 'working')], settingsOf(), {
      appFocused: () => Promise.resolve(true),
    })
    t.sessions.value = [session('a', 'done')]
    await flush()
    expect(t.shown).toEqual([])
    t.stop()
  })

  it('stays quiet when the user turned notifications off, and does not flood when they turn them on', async () => {
    const t = start([session('a', 'working')], settingsOf(false))
    t.sessions.value = [session('a', 'done')]
    await flush()
    expect(t.shown).toEqual([])
    t.settings.value = settingsOf(true)
    await flush()
    expect(t.shown).toEqual([])
    t.stop()
  })

  it('does not notify about chats that were already waiting when it started', async () => {
    const t = start([session('a', 'waiting_input')], settingsOf())
    t.sessions.value = [session('a', 'waiting_input', 'Renamed')]
    await flush()
    expect(t.shown).toEqual([])
    t.stop()
  })

  it('never asks the system for permission itself, only reads it', async () => {
    const t = start([session('a', 'working'), session('b', 'working')], settingsOf(), {
      permission: vi.fn(() => Promise.resolve('prompt' as const)),
    })
    t.sessions.value = [session('a', 'done'), session('b', 'failed')]
    await flush()
    expect(t.hooks.requestPermission).not.toHaveBeenCalled()
    expect(t.shown).toEqual([])
    t.stop()
  })

  it('shows what the permission allows, without a request', async () => {
    const t = start([session('a', 'working')], settingsOf())
    t.sessions.value = [session('a', 'done')]
    await flush()
    expect(t.hooks.requestPermission).not.toHaveBeenCalled()
    expect(t.shown).toHaveLength(1)
    t.stop()
  })

  it('leaves the chat title out unless the user opted in', async () => {
    const plain = start([session('a', 'working', 'Taxes 2026')], settingsOf())
    plain.sessions.value = [session('a', 'done', 'Taxes 2026')]
    await flush()
    expect(plain.shown[0]?.body).toBe('A chat finished.')
    plain.stop()
    const titled = start([session('a', 'working', 'Taxes 2026')], settingsOf(true, true))
    titled.sessions.value = [session('a', 'done', 'Taxes 2026')]
    await flush()
    expect(titled.shown[0]?.body).toBe('Taxes 2026 is done.')
    titled.stop()
  })

  it('shows nothing when the permission is refused', async () => {
    const t = start([session('a', 'working')], settingsOf(), {
      permission: () => Promise.resolve('denied' as const),
    })
    t.sessions.value = [session('a', 'done')]
    await flush()
    expect(t.shown).toEqual([])
    t.stop()
  })

  it('survives a shell that throws', async () => {
    const show = vi.fn(() => Promise.reject(new Error('no notification centre')))
    const t = start([session('a', 'working')], settingsOf(), { show })
    t.sessions.value = [session('a', 'done')]
    await flush()
    t.sessions.value = [session('a', 'failed')]
    await flush()
    expect(show).toHaveBeenCalledTimes(2)
    t.stop()
  })

  it('opens the chat a clicked notification belongs to', () => {
    const t = start([], settingsOf())
    t.open('a')
    expect(t.openSession).toHaveBeenCalledWith('a')
    t.stop()
  })

  it('stops watching when stopped', async () => {
    const t = start([session('a', 'working')], settingsOf())
    t.stop()
    t.sessions.value = [session('a', 'done')]
    await flush()
    expect(t.shown).toEqual([])
  })
})

describe('ensureNotifyPermission', () => {
  it('requests once when the state is prompt, and reports the result', async () => {
    const { hooks } = fakeHooks({ permission: () => Promise.resolve('prompt' as const) })
    expect(await ensureNotifyPermission(hooks)).toBe(true)
    expect(hooks.requestPermission).toHaveBeenCalledTimes(1)
  })

  it('does not ask when already granted, and says no when denied', async () => {
    const granted = fakeHooks()
    expect(await ensureNotifyPermission(granted.hooks)).toBe(true)
    expect(granted.hooks.requestPermission).not.toHaveBeenCalled()
    const denied = fakeHooks({ permission: () => Promise.resolve('denied' as const) })
    expect(await ensureNotifyPermission(denied.hooks)).toBe(false)
  })
})
