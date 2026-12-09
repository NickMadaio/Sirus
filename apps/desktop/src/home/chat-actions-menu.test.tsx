// @vitest-environment happy-dom
import type { ProjectSummary, SessionSummary } from '@sirus/app-api'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/preact'
import { h } from 'preact'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { HeaderChatActions } from './chat-actions-menu.js'
import { Sidebar } from './Sidebar.js'

afterEach(cleanup)

const NOW = Date.parse('2026-12-09T12:00:00.000Z')
const projects: ProjectSummary[] = [
  { id: 'p1', name: 'One', sessionCount: 2, needsYou: 0, folder: '/demo/p1', kind: 'folder' },
]
const make = (id: string, state: SessionSummary['state'] = 'done'): SessionSummary => ({
  id,
  title: `Chat ${id}`,
  projectId: 'p1',
  updatedAt: '2026-12-09T11:00:00.000Z',
  state,
})

type Remove = (id: string, stop: boolean) => Promise<boolean>

const sidebar = (sessions: readonly SessionSummary[], onDelete: Remove) =>
  h(Sidebar, {
    projects,
    sessions,
    needs: [],
    selectedId: null,
    view: 'projects',
    now: NOW,
    brainOpen: false,
    onView: vi.fn(),
    onSelect: vi.fn(),
    onNew: vi.fn(),
    onMove: vi.fn(),
    onDelete,
    onSettings: vi.fn(),
    onBrain: vi.fn(),
  })

function draw(
  sessions: readonly SessionSummary[] = [make('a'), make('b')],
  onDelete: Remove = () => Promise.resolve(true),
) {
  const del = vi.fn(onDelete)
  const view = render(sidebar(sessions, del))
  return { del, view }
}

const rowOf = (title: string): HTMLElement => {
  const item = screen.getByText(title).closest('li')
  if (item === null) throw new Error(`no row for ${title}`)
  return item
}

describe('a chat row menu', () => {
  it('has a keyboard-reachable ⋯ button per row that opens a menu with Delete chat', () => {
    draw()
    const button = within(rowOf('Chat a')).getByRole('button', { name: 'Actions for Chat a' })
    expect(button.getAttribute('tabindex')).not.toBe('-1')
    expect(button.getAttribute('aria-haspopup')).toBe('menu')
    fireEvent.click(button)
    expect(button.getAttribute('aria-expanded')).toBe('true')
    expect(screen.getByRole('menuitem', { name: 'Delete chat' })).toBeTruthy()
  })

  it('opens the same menu on right-click', () => {
    draw()
    fireEvent.contextMenu(rowOf('Chat b'))
    expect(screen.getByRole('menuitem', { name: 'Delete chat' })).toBeTruthy()
    expect(within(rowOf('Chat a')).queryByRole('menu')).toBeNull()
  })

  it('closes on Escape and gives focus back to the ⋯ button', () => {
    draw()
    const button = screen.getByRole('button', { name: 'Actions for Chat a' })
    fireEvent.click(button)
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
    expect(screen.queryByRole('menu')).toBeNull()
    expect(document.activeElement).toBe(button)
  })
})

describe('deleting from a row', () => {
  const ask = (title: string) => {
    fireEvent.click(screen.getByRole('button', { name: `Actions for ${title}` }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete chat' }))
  }

  it('asks first, and Cancel leaves the chat alone', () => {
    const { del } = draw()
    ask('Chat a')
    expect(screen.getByText('Delete this chat?')).toBeTruthy()
    expect(screen.getByText("It moves to SIRUS's trash folder.")).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(del).not.toHaveBeenCalled()
  })

  it('Escape cancels the confirmation', () => {
    const { del } = draw()
    ask('Chat a')
    fireEvent.keyDown(screen.getByRole('alertdialog'), { key: 'Escape' })
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(del).not.toHaveBeenCalled()
  })

  it('folds the row away, then deletes it', async () => {
    const { del } = draw()
    ask('Chat a')
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    expect(rowOf('Chat a').className).toContain('row-leaving')
    await waitFor(() => {
      expect(del).toHaveBeenCalledWith('a', false)
    })
  })

  it('brings the row back when the delete fails', async () => {
    const { del } = draw([make('a'), make('b')], () => Promise.resolve(false))
    ask('Chat a')
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    await waitFor(() => {
      expect(del).toHaveBeenCalled()
    })
    await waitFor(() => {
      expect(rowOf('Chat a').className).not.toContain('row-leaving')
    })
  })

  it('says so inside the confirmation when the delete fails, and clears it on cancel', async () => {
    draw([make('a')], () => Promise.resolve(false))
    ask('Chat a')
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toBe("Couldn't delete this chat. Try again.")
    expect(screen.getByRole('alertdialog')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    ask('Chat a')
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('offers Stop and delete for a running chat and asks the store to stop it', async () => {
    const { del } = draw([make('a', 'working')])
    ask('Chat a')
    expect(screen.getByText(/still running/i)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Stop and delete' }))
    await waitFor(() => {
      expect(del).toHaveBeenCalledWith('a', true)
    })
  })
})

describe('new rows', () => {
  it('ease in when added after the first load, not on the first load', () => {
    const { del, view } = draw([make('a')])
    expect(rowOf('Chat a').className).not.toContain('row-entering')
    view.rerender(sidebar([make('b'), make('a')], del))
    expect(rowOf('Chat b').className).toContain('row-entering')
    expect(rowOf('Chat a').className).not.toContain('row-entering')
  })
})

describe('the thread header', () => {
  it('deletes through the same menu and confirmation', () => {
    const onDelete = vi.fn()
    render(h(HeaderChatActions, { title: 'Chat a', running: false, onDelete }))
    fireEvent.click(screen.getByRole('button', { name: 'Actions for Chat a' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete chat' }))
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    expect(onDelete).toHaveBeenCalledTimes(1)
  })
})
