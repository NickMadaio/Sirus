import { describe, expect, it } from 'vitest'
import {
  emptyMemory,
  isNotifyEnabled,
  noticeFor,
  planNotices,
  type NotifyState,
  type SessionBrief,
} from './notify-rules.js'

const s = (id: string, state: SessionBrief['state'], title = `Chat ${id}`): SessionBrief => ({
  id,
  title,
  state,
})

describe('planNotices', () => {
  it('learns the starting states without notifying about them', () => {
    const first = planNotices(emptyMemory, [s('a', 'waiting_approval'), s('b', 'done')])
    expect(first.notices).toEqual([])
    expect(first.memory.get('a')).toBe('waiting_approval')
  })

  it('notifies when a chat starts waiting for approval or an answer', () => {
    const base = planNotices(emptyMemory, [s('a', 'working'), s('b', 'working')]).memory
    const next = planNotices(base, [s('a', 'waiting_approval'), s('b', 'waiting_input')])
    expect(next.notices.map((n) => [n.sessionId, n.state])).toEqual([
      ['a', 'waiting_approval'],
      ['b', 'waiting_input'],
    ])
  })

  it('notifies when a turn ends done or failed, but not when it is cancelled or working', () => {
    const base = planNotices(emptyMemory, [s('a', 'working'), s('b', 'working'), s('c', 'working')])
    const next = planNotices(base.memory, [s('a', 'done'), s('b', 'failed'), s('c', 'cancelled')])
    expect(next.notices.map((n) => n.state)).toEqual(['done', 'failed'])
    expect(planNotices(base.memory, [s('a', 'paused')]).notices).toEqual([])
  })

  it('does not repeat itself when the same state is reported again', () => {
    const base = planNotices(emptyMemory, [s('a', 'working')]).memory
    const once = planNotices(base, [s('a', 'done')])
    expect(once.notices).toHaveLength(1)
    expect(planNotices(once.memory, [s('a', 'done', 'Renamed')]).notices).toEqual([])
  })

  it('notifies again for a later wait in the same chat', () => {
    let memory = planNotices(emptyMemory, [s('a', 'working')]).memory
    memory = planNotices(memory, [s('a', 'waiting_approval')]).memory
    memory = planNotices(memory, [s('a', 'working')]).memory
    expect(planNotices(memory, [s('a', 'waiting_input')]).notices).toHaveLength(1)
  })

  it('notifies for a chat first seen after the start that is already waiting', () => {
    const base = planNotices(emptyMemory, [s('a', 'idle')]).memory
    expect(planNotices(base, [s('a', 'idle'), s('b', 'waiting_input')]).notices).toHaveLength(1)
  })

  it('never changes the memory it was given', () => {
    const base = planNotices(emptyMemory, [s('a', 'working')]).memory
    planNotices(base, [s('a', 'done')])
    expect(base.get('a')).toBe('working')
  })
})

describe('noticeFor', () => {
  it('words each case without naming the chat by default', () => {
    const body = (state: SessionBrief['state'] & NotifyState) =>
      noticeFor(s('a', state, 'Secret plans'), state).body
    expect(body('waiting_approval')).toBe('A chat needs your OK.')
    expect(body('waiting_input')).toBe('A chat has a question for you.')
    expect(body('done')).toBe('A chat finished.')
    expect(body('failed')).toBe('A chat failed.')
  })

  it('names the chat only when asked to', () => {
    const named = (state: NotifyState) => noticeFor(s('a', state, 'Fix tests'), state, true).body
    expect(named('waiting_approval')).toBe('Fix tests needs your OK.')
    expect(named('waiting_input')).toBe('Fix tests has a question for you.')
    expect(named('done')).toBe('Fix tests is done.')
    expect(named('failed')).toBe('Fix tests did not finish.')
  })

  it('carries the titles option through planNotices', () => {
    const base = planNotices(emptyMemory, [s('a', 'working', 'Fix tests')]).memory
    const next = planNotices(base, [s('a', 'done', 'Fix tests')], true)
    expect(next.notices[0]?.body).toBe('Fix tests is done.')
  })

  it('uses a plain name for an untitled chat', () => {
    expect(noticeFor(s('a', 'done', ''), 'done', true).body).toBe('Your chat is done.')
  })
})

describe('isNotifyEnabled', () => {
  it('is on unless the setting says false', () => {
    expect(isNotifyEnabled(null)).toBe(true)
    expect(isNotifyEnabled({})).toBe(true)
    expect(isNotifyEnabled({ notifications: true })).toBe(true)
    expect(isNotifyEnabled({ notifications: false })).toBe(false)
  })
})
