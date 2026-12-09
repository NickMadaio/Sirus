// @vitest-environment happy-dom
/* eslint-disable @typescript-eslint/no-non-null-assertion -- tests poke at partial doubles */
import type { ProjectSummary, SessionSummary } from '@sirus/app-api'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/preact'
import { h } from 'preact'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { dropTarget } from './drag.js'
import { Sidebar } from './Sidebar.js'

afterEach(cleanup)

const NOW = Date.parse('2026-12-09T12:00:00.000Z')
const sessions: SessionSummary[] = [
  {
    id: 'a',
    title: 'Alpha',
    projectId: 'p1',
    updatedAt: '2026-12-09T11:00:00.000Z',
    state: 'waiting_approval',
    lastNote: 'Asking',
  },
  { id: 'b', title: 'Beta', projectId: 'p1', updatedAt: '2026-12-09T10:00:00.000Z', state: 'done' },
  {
    id: 'c',
    title: 'Gamma',
    projectId: 'p2',
    updatedAt: '2026-12-08T10:00:00.000Z',
    state: 'idle',
  },
]
const projects: ProjectSummary[] = [
  { id: 'p1', name: 'One', sessionCount: 2, needsYou: 1 },
  { id: 'p2', name: 'Two', sessionCount: 1, needsYou: 0 },
]

function draw(view: 'projects' | 'needs' = 'projects') {
  const handlers = {
    onView: vi.fn(),
    onSelect: vi.fn(),
    onNew: vi.fn(),
    onMove: vi.fn(),
    onSettings: vi.fn(),
    onBrain: vi.fn(),
  }
  render(
    h(Sidebar, {
      projects,
      sessions,
      needs: sessions.filter((s) => s.state === 'waiting_approval'),
      selectedId: 'a',
      view,
      now: NOW,
      brainOpen: false,
      ...handlers,
    }),
  )
  return handlers
}

const dataTransfer = (id: string) => ({ getData: () => id, setData: vi.fn(), effectAllowed: '' })

describe('dropTarget', () => {
  it('moves to a different project and ignores same-project or unknown drops', () => {
    expect(dropTarget('a', sessions, 'p2')).toEqual({ sessionId: 'a', projectId: 'p2' })
    expect(dropTarget('a', sessions, 'p1')).toBeNull()
    expect(dropTarget('zzz', sessions, 'p2')).toBeNull()
  })
})

describe('Sidebar', () => {
  it('lists projects with their chats and status chips', () => {
    draw()
    expect(screen.getByText('One')).toBeTruthy()
    expect(screen.getByText('Alpha')).toBeTruthy()
    expect(screen.getByText('needs you')).toBeTruthy()
    expect(screen.getByText('done')).toBeTruthy()
    expect(screen.getByText('1 h')).toBeTruthy()
    expect(screen.getByText('Asking')).toBeTruthy()
    expect(screen.getByText('Alpha').closest('button')?.getAttribute('aria-current')).toBe('true')
  })

  it('selects, creates, opens settings and toggles the needs-you view', () => {
    const h1 = draw()
    fireEvent.click(screen.getByText('Beta'))
    expect(h1.onSelect).toHaveBeenCalledWith('b')
    fireEvent.click(screen.getByText('New chat'))
    expect(h1.onNew).toHaveBeenCalledWith()
    fireEvent.click(screen.getByLabelText('New chat in Two'))
    expect(h1.onNew).toHaveBeenCalledWith('p2')
    fireEvent.click(screen.getByLabelText('Settings'))
    expect(h1.onSettings).toHaveBeenCalled()
    fireEvent.click(screen.getByText('Needs you'))
    expect(h1.onView).toHaveBeenCalledWith('needs')
  })

  it('shows only the chats waiting on you in the needs view', () => {
    const handlers = draw('needs')
    expect(screen.queryByText('Beta')).toBeNull()
    expect(screen.getByText('Alpha')).toBeTruthy()
    fireEvent.click(screen.getByText('Needs you'))
    expect(handlers.onView).toHaveBeenCalledWith('projects')
  })

  it('says so when nothing needs you', () => {
    render(
      h(Sidebar, {
        projects,
        sessions: [],
        needs: [],
        selectedId: null,
        view: 'needs',
        now: NOW,
        brainOpen: false,
        onBrain: vi.fn(),
        onView: vi.fn(),
        onSelect: vi.fn(),
        onNew: vi.fn(),
        onMove: vi.fn(),
        onSettings: vi.fn(),
      }),
    )
    expect(screen.getByText('Nothing is waiting on you.')).toBeTruthy()
  })

  it('collapses a project', () => {
    draw()
    fireEvent.click(screen.getByText('One'))
    expect(screen.queryByText('Alpha')).toBeNull()
    fireEvent.click(screen.getByText('One'))
    expect(screen.getByText('Alpha')).toBeTruthy()
  })

  it('dragging a chat onto another project moves it', () => {
    const handlers = draw()
    const row = screen.getByText('Alpha').closest('button') as HTMLElement
    const transfer = dataTransfer('a')
    fireEvent.dragStart(row, { dataTransfer: transfer })
    expect(transfer.setData).toHaveBeenCalledWith('text/plain', 'a')
    const group = screen.getByText('Two').closest('section')!
    fireEvent.dragOver(group, { dataTransfer: transfer })
    expect(group.className).toContain('group-over')
    fireEvent.drop(group, { dataTransfer: transfer })
    expect(handlers.onMove).toHaveBeenCalledWith('a', 'p2')
    expect(group.className).not.toContain('group-over')
  })

  it('dropping on its own project, or with no data, does nothing', () => {
    const handlers = draw()
    const own = screen.getByText('One').closest('section')!
    fireEvent.drop(own, { dataTransfer: dataTransfer('a') })
    fireEvent.drop(own, { dataTransfer: dataTransfer('') })
    fireEvent.dragOver(own, { dataTransfer: dataTransfer('a') })
    fireEvent.dragLeave(own)
    expect(handlers.onMove).not.toHaveBeenCalled()
    expect(within(own).getByText('Alpha')).toBeTruthy()
  })
})
