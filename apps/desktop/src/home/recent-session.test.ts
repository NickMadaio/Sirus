import type { SessionSummary } from '@sirus/app-api'
import { describe, expect, it } from 'vitest'
import { latestSessionOf, mostRecentSession, resumeLabel } from './recent-session.js'

const make = (
  id: string,
  updatedAt: string,
  projectId = 'p',
  title = `Chat ${id}`,
): SessionSummary => ({
  id,
  title,
  projectId,
  updatedAt,
  state: 'done',
})

describe('mostRecentSession', () => {
  it('picks the newest by update time, or null', () => {
    const list = [make('a', '2026-12-09T10:00:00.000Z'), make('b', '2026-12-09T11:00:00.000Z')]
    expect(mostRecentSession(list)?.id).toBe('b')
    expect(mostRecentSession([])).toBeNull()
  })
})

describe('latestSessionOf', () => {
  it('picks the newest chat of that project only', () => {
    const list = [
      make('a', '2026-12-09T10:00:00.000Z', 'x'),
      make('b', '2026-12-09T12:00:00.000Z', 'y'),
      make('c', '2026-12-09T11:00:00.000Z', 'x'),
    ]
    expect(latestSessionOf(list, 'x')?.id).toBe('c')
    expect(latestSessionOf(list, 'none')).toBeNull()
  })
})

describe('resumeLabel', () => {
  const now = Date.parse('2026-12-09T12:00:00.000Z')
  it('quotes the title with its age', () => {
    expect(
      resumeLabel(make('a', '2026-12-09T10:00:00.000Z', 'p', 'Fix the drag handler'), now),
    ).toBe('“Fix the drag handler” · 2h')
  })
  it('shortens a long title and names an untitled chat', () => {
    const long = resumeLabel(make('a', '2026-12-09T11:55:00.000Z', 'p', 'x'.repeat(80)), now)
    expect(long.length).toBeLessThan(50)
    expect(long).toContain('…')
    expect(resumeLabel(make('a', '2026-12-09T11:55:00.000Z', 'p', ' '), now)).toBe(
      '“New chat” · 5m',
    )
  })
})
