// @vitest-environment happy-dom
/* eslint-disable @typescript-eslint/no-non-null-assertion -- tests poke at partial doubles */
import type { CreateProjectBody, ProjectSummary } from '@sirus/app-api'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact'
import { h } from 'preact'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ProjectResult } from '../state/projects.js'
import { addMenuEntries } from './project-add.js'
import { FolderChip } from './folder-chip.js'
import type { ProjectManage } from './project-group.js'
import { chatFolder } from './HomeApp.js'
import { Sidebar } from './Sidebar.js'

afterEach(() => {
  cleanup()
  delete window.__SIRUS__
})

const NOW = Date.parse('2026-12-09T12:00:00.000Z')
const row = (id: string, name: string, kind: ProjectSummary['kind']): ProjectSummary => ({
  id,
  name,
  sessionCount: 0,
  needsYou: 0,
  folder: `/Users/sam/${name}`,
  kind,
})
const GENERAL = row('general', 'General', 'general')
const NOTES = row('p1', 'Notes', 'folder')
const OK: ProjectResult = { ok: true }

function draw(manage: Partial<ProjectManage> = {}, onNew = vi.fn()) {
  const full: ProjectManage = {
    create: vi.fn(() =>
      Promise.resolve<ProjectResult>({ ok: true, project: row('n', 'New', 'folder') }),
    ),
    rename: vi.fn(() => Promise.resolve(OK)),
    remove: vi.fn(() => Promise.resolve(OK)),
    ...manage,
  }
  render(
    h(Sidebar, {
      projects: [GENERAL, NOTES],
      sessions: [],
      needs: [],
      selectedId: null,
      view: 'projects',
      now: NOW,
      brainOpen: false,
      manage: full,
      onView: vi.fn(),
      onSelect: vi.fn(),
      onNew,
      onMove: vi.fn(),
      onDelete: () => Promise.resolve(true),
      onSettings: vi.fn(),
      onBrain: vi.fn(),
    }),
  )
  return { full, onNew }
}

const openAdd = () => {
  fireEvent.click(screen.getByRole('button', { name: 'Add a project' }))
}

describe('the + menu', () => {
  it('lists the entries, hiding Choose folder without a native dialog', () => {
    expect(addMenuEntries(true).map((e) => e.label)).toEqual(['New folder…', 'Choose folder…'])
    expect(addMenuEntries(false).map((e) => e.label)).toEqual(['New folder…'])
    draw()
    openAdd()
    expect(screen.queryByRole('menuitem', { name: 'Choose folder…' })).toBeNull()
    expect(screen.getByRole('menuitem', { name: 'New folder…' })).toBeTruthy()
  })

  it('chooses a folder: picks, adopts it, then starts a chat in it', async () => {
    window.__SIRUS__ = { pickFolder: () => Promise.resolve('/Users/sam/Docs') }
    const { full, onNew } = draw()
    openAdd()
    fireEvent.click(screen.getByRole('menuitem', { name: 'Choose folder…' }))
    await waitFor(() => {
      expect(full.create).toHaveBeenCalledWith({ mode: 'select', folder: '/Users/sam/Docs' })
    })
    await waitFor(() => {
      expect(onNew).toHaveBeenCalledWith('n')
    })
  })

  it('does nothing when the dialog is cancelled, and says why when adopting fails', async () => {
    window.__SIRUS__ = { pickFolder: () => Promise.resolve(null) }
    const { full } = draw()
    openAdd()
    fireEvent.click(screen.getByRole('menuitem', { name: 'Choose folder…' }))
    await Promise.resolve()
    expect(full.create).not.toHaveBeenCalled()
    cleanup()
    window.__SIRUS__ = { pickFolder: () => Promise.resolve('/x') }
    draw({ create: () => Promise.resolve({ ok: false, message: 'Already a project.' }) })
    openAdd()
    fireEvent.click(screen.getByRole('menuitem', { name: 'Choose folder…' }))
    expect((await screen.findByRole('alert')).textContent).toBe('Already a project.')
  })

  it('says so when the dialog itself fails', async () => {
    window.__SIRUS__ = { pickFolder: () => Promise.reject(new Error('no')) }
    draw()
    openAdd()
    fireEvent.click(screen.getByRole('menuitem', { name: 'Choose folder…' }))
    expect((await screen.findByRole('alert')).textContent).toContain('folder chooser')
  })
})

describe('the new folder card', () => {
  const openCard = () => {
    openAdd()
    fireEvent.click(screen.getByRole('menuitem', { name: 'New folder…' }))
  }

  it('shows the default location and no Change button without a dialog', () => {
    draw()
    openCard()
    expect(screen.getByText('~/SIRUS')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Change…' })).toBeNull()
  })

  it('creates with the name in the default place, then starts a chat there', async () => {
    const { full, onNew } = draw()
    openCard()
    fireEvent.input(screen.getByLabelText('Name'), { target: { value: ' Plans ' } })
    fireEvent.submit(screen.getByLabelText('Name').closest('form')!)
    await waitFor(() => {
      expect(full.create).toHaveBeenCalledWith({ mode: 'create', name: 'Plans' })
    })
    await waitFor(() => {
      expect(onNew).toHaveBeenCalledWith('n')
      expect(screen.queryByLabelText('Name')).toBeNull()
    })
  })

  it('keeps Create off until there is a name', () => {
    draw()
    openCard()
    expect(screen.getByRole('button', { name: 'Create' }).hasAttribute('disabled')).toBe(true)
  })

  it('changes the location with the native dialog and sends it as the parent', async () => {
    window.__SIRUS__ = { pickFolder: () => Promise.resolve('/Users/sam/Work') }
    const { full } = draw()
    openCard()
    fireEvent.click(screen.getByRole('button', { name: 'Change…' }))
    expect(await screen.findByText('~/Work')).toBeTruthy()
    fireEvent.input(screen.getByLabelText('Name'), { target: { value: 'A' } })
    fireEvent.submit(screen.getByLabelText('Name').closest('form')!)
    await waitFor(() => {
      expect(full.create).toHaveBeenCalledWith<[CreateProjectBody]>({
        mode: 'create',
        name: 'A',
        parent: '/Users/sam/Work',
      })
    })
  })

  it('shows the 422 message inline and stays open; Escape closes', async () => {
    draw({ create: () => Promise.resolve({ ok: false, message: 'That name is taken.' }) })
    openCard()
    fireEvent.input(screen.getByLabelText('Name'), { target: { value: 'A' } })
    fireEvent.submit(screen.getByLabelText('Name').closest('form')!)
    expect((await screen.findByRole('alert')).textContent).toBe('That name is taken.')
    fireEvent.keyDown(screen.getByLabelText('Name'), { key: 'Escape' })
    expect(screen.queryByLabelText('Name')).toBeNull()
  })

  it('closes on Cancel and on a press outside', () => {
    draw()
    openCard()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByLabelText('Name')).toBeNull()
    openCard()
    fireEvent.pointerDown(document.body)
    expect(screen.queryByLabelText('Name')).toBeNull()
  })
})

describe('project rows', () => {
  const heads = () => screen.getAllByRole('button', { expanded: true }).map((b) => b.textContent)

  it('pins General first with its own icon', () => {
    draw()
    expect(heads()[0]).toContain('General')
    expect(screen.getByRole('button', { name: /^General/ }).querySelector('svg')).not.toBeNull()
  })

  it('gives General only Show in Finder and a folder project all three', () => {
    window.__SIRUS__ = { revealFolder: () => Promise.resolve() }
    draw()
    fireEvent.click(screen.getByRole('button', { name: 'Actions for General' }))
    expect(screen.getAllByRole('menuitem').map((i) => i.textContent)).toEqual(['Show in Finder'])
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
    fireEvent.click(screen.getByRole('button', { name: 'Actions for Notes' }))
    expect(screen.getAllByRole('menuitem').map((i) => i.textContent)).toEqual([
      'Show in Finder',
      'Rename',
      'Remove from SIRUS',
    ])
  })

  it('shows General no menu at all without a shell, and a folder only Rename and Remove', () => {
    draw()
    expect(screen.queryByRole('button', { name: 'Actions for General' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Actions for Notes' }))
    expect(screen.getAllByRole('menuitem').map((i) => i.textContent)).toEqual([
      'Rename',
      'Remove from SIRUS',
    ])
  })

  it('reveals the project folder', () => {
    const revealFolder = vi.fn(() => Promise.resolve())
    window.__SIRUS__ = { revealFolder }
    draw()
    fireEvent.click(screen.getByRole('button', { name: 'Actions for Notes' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Show in Finder' }))
    expect(revealFolder).toHaveBeenCalledWith('/Users/sam/Notes')
  })

  const startRename = () => {
    fireEvent.click(screen.getByRole('button', { name: 'Actions for Notes' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Rename' }))
    return screen.getByLabelText<HTMLInputElement>('Project name')
  }

  it('renames in place: Enter saves', async () => {
    const { full } = draw()
    const input = startRename()
    expect(input.value).toBe('Notes')
    fireEvent.input(input, { target: { value: 'Ideas' } })
    fireEvent.submit(input.closest('form')!)
    await waitFor(() => {
      expect(full.rename).toHaveBeenCalledWith('p1', 'Ideas')
      expect(screen.queryByLabelText('Project name')).toBeNull()
    })
  })

  it('leaves quietly when the name is unchanged, and Escape cancels', () => {
    const { full } = draw()
    fireEvent.submit(startRename().closest('form')!)
    expect(full.rename).not.toHaveBeenCalled()
    expect(screen.queryByLabelText('Project name')).toBeNull()
    fireEvent.keyDown(startRename(), { key: 'Escape' })
    expect(screen.queryByLabelText('Project name')).toBeNull()
  })

  it('shows the 422 message and keeps the field', async () => {
    draw({ rename: () => Promise.resolve({ ok: false, message: 'Name is taken.' }) })
    const input = startRename()
    fireEvent.input(input, { target: { value: 'Other' } })
    fireEvent.submit(input.closest('form')!)
    expect((await screen.findByRole('alert')).textContent).toBe('Name is taken.')
    expect(screen.getByLabelText('Project name')).toBeTruthy()
  })

  const askRemove = () => {
    fireEvent.click(screen.getByRole('button', { name: 'Actions for Notes' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Remove from SIRUS' }))
  }

  it('confirms before removing, with plain copy', async () => {
    const { full } = draw()
    askRemove()
    expect(screen.getByText('Remove “Notes” from SIRUS?')).toBeTruthy()
    expect(screen.getByText(/files stay on your Mac/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }))
    await waitFor(() => {
      expect(full.remove).toHaveBeenCalledWith('p1')
      expect(screen.queryByRole('alertdialog')).toBeNull()
    })
  })

  it('shows a refusal inside the confirmation, and Cancel removes nothing', async () => {
    const remove = vi.fn(() =>
      Promise.resolve<ProjectResult>({
        ok: false,
        message: 'A chat in this project is still running.',
      }),
    )
    draw({ remove })
    askRemove()
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }))
    expect((await screen.findByRole('alert')).textContent).toBe(
      'A chat in this project is still running.',
    )
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(remove).toHaveBeenCalledTimes(1)
  })
})

describe('the folder chip', () => {
  it('abbreviates home, keeps the full path in the title and reveals on click', () => {
    const revealFolder = vi.fn(() => Promise.resolve())
    window.__SIRUS__ = { revealFolder }
    render(h(FolderChip, { folder: '/Users/sam/SIRUS/Research' }))
    const chip = screen.getByRole('button')
    expect(chip.textContent).toBe('~/SIRUS/Research')
    expect(chip.getAttribute('title')).toBe('/Users/sam/SIRUS/Research')
    fireEvent.click(chip)
    expect(revealFolder).toHaveBeenCalledWith('/Users/sam/SIRUS/Research')
  })

  it('is plain text without a shell', () => {
    render(h(FolderChip, { folder: '/Users/sam/SIRUS/Research' }))
    expect(screen.queryByRole('button')).toBeNull()
    expect(screen.getByTitle('/Users/sam/SIRUS/Research').textContent).toBe('~/SIRUS/Research')
  })

  it('finds the folder of a chat project', () => {
    expect(chatFolder([GENERAL, NOTES], 'p1')).toBe('/Users/sam/Notes')
    expect(chatFolder([GENERAL], 'gone')).toBeNull()
  })
})
