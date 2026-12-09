import type { SessionSummary } from '@sirus/app-api'
import { describe, expect, it } from 'vitest'
import { bubbleView } from './bubble-state.js'

const NOW = Date.parse('2026-12-09T12:00:00.000Z')
const s = (
  id: string,
  state: SessionSummary['state'],
  extra: Partial<SessionSummary> = {},
): SessionSummary => ({
  id,
  title: `Chat ${id}`,
  projectId: 'p',
  state,
  updatedAt: '2026-12-09T11:58:00.000Z',
  ...extra,
})

describe('bubbleView', () => {
  it('is idle with nothing to show', () => {
    expect(bubbleView([], NOW)).toEqual({ mode: 'idle', line: 'Ready' })
    expect(bubbleView([s('a', 'idle')], NOW).mode).toBe('idle')
  })

  it('shows working with the latest note', () => {
    expect(bubbleView([s('a', 'working', { lastNote: 'Reading arxiv.org' })], NOW)).toEqual({
      mode: 'working',
      line: 'Reading arxiv.org',
    })
    expect(bubbleView([s('a', 'working')], NOW).line).toBe('Working')
  })

  it('needs-you beats working', () => {
    const view = bubbleView([s('a', 'working'), s('b', 'waiting_approval')], NOW)
    expect(view.mode).toBe('needs-you')
    expect(view.line).toBe('Waiting for your answer')
    expect(bubbleView([s('b', 'waiting_input', { lastNote: 'Pick one' })], NOW).line).toBe(
      'Pick one',
    )
  })

  it('shows done only shortly after a finish', () => {
    expect(bubbleView([s('a', 'done')], NOW)).toEqual({ mode: 'done', line: 'Chat a' })
    expect(bubbleView([s('a', 'done', { updatedAt: '2026-12-09T09:00:00.000Z' })], NOW).mode).toBe(
      'idle',
    )
  })
})
