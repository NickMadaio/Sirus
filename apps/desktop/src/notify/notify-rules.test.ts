import { describe, expect, it } from 'vitest'
import {
  emptyMemory,
  isNotifyEnabled,
  noticeFor,
  planNotices,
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
  it('words each case, naming the chat', () => {
    expect(noticeFor(s('a', 'waiting_approval', 'Fix tests'), 'waiting_approval').body).toBe(
      'Fix tests needs your OK.',
    )
    expect(noticeFor(s('a', 'waiting_input', 'Fix tests'), 'waiting_input').body).toBe(
      'Fix tests has a question for you.',
    )
    expect(noticeFor(s('a', 'done', 'Fix tests'), 'done').body).toBe('Fix tests is done.')
    expect(noticeFor(s('a', 'failed', 'Fix tests'), 'failed').body).toBe(
      'Fix tests did not finish.',
    )
  })

  it('uses a plain name for an untitled chat', () => {
    expect(noticeFor(s('a', 'done', ''), 'done').body).toBe('Your chat is done.')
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
