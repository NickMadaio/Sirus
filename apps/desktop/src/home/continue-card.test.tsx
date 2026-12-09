// @vitest-environment happy-dom
import type { SessionSummary } from '@sirus/app-api'
import { cleanup, fireEvent, render, screen } from '@testing-library/preact'
import { h } from 'preact'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ContinueCard, mostRecentSession } from './continue-card.js'

afterEach(cleanup)

const make = (id: string, updatedAt: string, lastNote?: string): SessionSummary => ({
  id,
  title: `Chat ${id}`,
  projectId: 'p',
  updatedAt,
  state: 'done',
  ...(lastNote === undefined ? {} : { lastNote }),
})

describe('mostRecentSession', () => {
  it('picks the newest by update time, or null', () => {
    const list = [make('a', '2026-12-09T10:00:00.000Z'), make('b', '2026-12-09T11:00:00.000Z')]
    expect(mostRecentSession(list)?.id).toBe('b')
    expect(mostRecentSession([])).toBeNull()
  })
})

describe('ContinueCard', () => {
  it('shows the snippet and opens the session', () => {
    const onOpen = vi.fn()
    const session = make('a', '2026-12-09T10:00:00.000Z', 'One test needs a fake timer')
    render(h(ContinueCard, { session, onOpen }))
    expect(screen.getByText('Continue the conversation')).toBeTruthy()
    expect(screen.getByText('One test needs a fake timer')).toBeTruthy()
    fireEvent.click(screen.getByRole('button'))
    expect(onOpen).toHaveBeenCalledWith('a')
  })

  it('falls back to the title without a note', () => {
    render(h(ContinueCard, { session: make('a', '2026-12-09T10:00:00.000Z'), onOpen: vi.fn() }))
    expect(screen.getByText('Chat a')).toBeTruthy()
  })

  it('renders nothing without a session', () => {
    const { container } = render(h(ContinueCard, { session: null, onOpen: vi.fn() }))
    expect(container.innerHTML).toBe('')
  })
})

describe('ContinueCard markdown', () => {
  it('shows the note as plain text', () => {
    render(
      h(ContinueCard, {
        session: make('a', '2026-12-09T10:00:00.000Z', 'Fixed **the** `bug` in [docs](x)'),
        onOpen: vi.fn(),
      }),
    )
    expect(screen.getByText('Fixed the bug in docs')).toBeTruthy()
  })
})
