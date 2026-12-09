import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FakeEventSource, session, startedEvent } from './fixtures.js'
import type { ProjectSummary } from './schemas.js'
import { openStream, type StreamStatus } from './stream.js'

function open(
  extra: {
    onStatus?: (s: StreamStatus) => void
    onSessionRemoved?: (id: string) => void
    onProjectChanged?: (project: ProjectSummary) => void
    onProjectRemoved?: (id: string) => void
  } = {},
) {
  const onEvent = vi.fn()
  const onSession = vi.fn()
  const close = openStream({
    baseUrl: 'http://h',
    token: 'a b',
    EventSourceImpl: FakeEventSource,
    onEvent,
    onSession,
    baseDelayMs: 100,
    maxDelayMs: 350,
    ...extra,
  })
  return { onEvent, onSession, close }
}

describe('openStream', () => {
  beforeEach(() => {
    FakeEventSource.instances = []
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('encodes the token and delivers validated frames', () => {
    const { onEvent, onSession } = open()
    const source = FakeEventSource.instances[0]
    expect(source?.url).toBe('http://h/api/stream?token=a%20b')
    source?.emit('turn', JSON.stringify({ sessionId: 's1', event: startedEvent }))
    source?.emit('session', JSON.stringify(session))
    expect(onEvent).toHaveBeenCalledWith({ sessionId: 's1', event: startedEvent })
    expect(onSession).toHaveBeenCalledWith(session)
  })

  it('delivers a validated session-removed frame', () => {
    const onSessionRemoved = vi.fn()
    open({ onSessionRemoved })
    const source = FakeEventSource.instances[0]
    source?.emit('session-removed', JSON.stringify({ sessionId: 's1' }))
    source?.emit('session-removed', JSON.stringify({ nope: 1 }))
    source?.emit('session-removed', '{bad')
    expect(onSessionRemoved).toHaveBeenCalledTimes(1)
    expect(onSessionRemoved).toHaveBeenCalledWith('s1')
  })

  it('delivers validated project-changed and project-removed frames, and skips bad ones', () => {
    const onProjectChanged = vi.fn()
    const onProjectRemoved = vi.fn()
    open({ onProjectChanged, onProjectRemoved })
    const source = FakeEventSource.instances[0]
    const project = {
      id: 'p',
      name: 'P',
      sessionCount: 1,
      needsYou: 0,
      folder: '/h/P',
      kind: 'folder',
    }
    source?.emit('project-changed', JSON.stringify(project))
    source?.emit('project-changed', JSON.stringify({ id: 'p' }))
    source?.emit('project-removed', JSON.stringify({ projectId: 'p' }))
    source?.emit('project-removed', '{bad')
    expect(onProjectChanged).toHaveBeenCalledTimes(1)
    expect(onProjectChanged).toHaveBeenCalledWith(project)
    expect(onProjectRemoved).toHaveBeenCalledWith('p')
    expect(onProjectRemoved).toHaveBeenCalledTimes(1)
  })

  it('skips malformed and invalid frames', () => {
    const { onEvent, onSession } = open()
    const source = FakeEventSource.instances[0]
    source?.emit('turn', '{not json')
    source?.emit('turn', JSON.stringify({ sessionId: 's1', event: { type: 'bogus' } }))
    source?.emit('session', JSON.stringify({ id: 1 }))
    expect(onEvent).not.toHaveBeenCalled()
    expect(onSession).not.toHaveBeenCalled()
  })

  it('reconnects with doubling, capped backoff and resets after opening', () => {
    const statuses: StreamStatus[] = []
    open({ onStatus: (s) => statuses.push(s) })
    const fail = (): void => {
      FakeEventSource.instances.at(-1)?.onerror?.({})
    }
    fail()
    expect(FakeEventSource.instances).toHaveLength(1)
    vi.advanceTimersByTime(100)
    expect(FakeEventSource.instances).toHaveLength(2)
    fail()
    vi.advanceTimersByTime(199)
    expect(FakeEventSource.instances).toHaveLength(2)
    vi.advanceTimersByTime(1)
    expect(FakeEventSource.instances).toHaveLength(3)
    fail()
    vi.advanceTimersByTime(350)
    expect(FakeEventSource.instances).toHaveLength(4)
    FakeEventSource.instances.at(-1)?.onopen?.({})
    fail()
    vi.advanceTimersByTime(100)
    expect(FakeEventSource.instances).toHaveLength(5)
    expect(FakeEventSource.instances[0]?.closed).toBe(true)
    expect(statuses).toContain('open')
    expect(statuses).toContain('reconnecting')
  })

  it('stops for good once closed', () => {
    const statuses: StreamStatus[] = []
    const { close } = open({ onStatus: (s) => statuses.push(s) })
    FakeEventSource.instances[0]?.onerror?.({})
    close()
    vi.advanceTimersByTime(10_000)
    expect(FakeEventSource.instances).toHaveLength(1)
    expect(statuses.at(-1)).toBe('closed')
  })

  it('does not reconnect when an error arrives after close', () => {
    const { close } = open()
    const source = FakeEventSource.instances[0]
    close()
    source?.onerror?.({})
    vi.advanceTimersByTime(10_000)
    expect(FakeEventSource.instances).toHaveLength(1)
    expect(source?.closed).toBe(true)
  })
})
