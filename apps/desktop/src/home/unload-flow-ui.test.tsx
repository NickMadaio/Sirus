// @vitest-environment happy-dom
import type { MemoryModel, SystemMemory } from '@sirus/app-api'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/preact'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { LoadedNow } from './settings-sections/loaded-now.js'
import type { ModelsApi } from './settings-sections/types.js'

afterEach(cleanup)

const GIB = 1024 ** 3
const at = (name: string, owner: 'sirus' | 'other'): MemoryModel => ({
  name,
  sizeBytes: GIB,
  vramBytes: GIB,
  contextLength: 8192,
  expiresAt: '2026-12-09T10:30:00.000Z',
  owner,
})
const memory: SystemMemory = {
  totalBytes: 32 * GIB,
  availableBytes: 10 * GIB,
  gpuBudgetBytes: 21 * GIB,
  marginBytes: GIB,
  sirusBytes: GIB,
  otherBytes: GIB,
  loaded: [at('mine:4b', 'sirus'), at('theirs:9b', 'other')],
}

function api(overrides: Partial<ModelsApi> = {}): ModelsApi {
  return {
    memory,
    refresh: vi.fn(() => Promise.resolve()),
    load: vi.fn(() => Promise.resolve(null)),
    unload: vi.fn(() => Promise.resolve(null)),
    ...overrides,
  }
}

const row = (name: string): HTMLElement => {
  const found = screen.getByText(name).closest('li')
  if (found === null) throw new Error(`no row ${name}`)
  return found
}
const rowButton = (name: string): HTMLElement => {
  const found = row(name).querySelector('button')
  if (found === null) throw new Error(`no button ${name}`)
  return found
}

describe('unload menu and question: busy', () => {
  it('disables the menu Unload while an unload is under way, and starts nothing twice', async () => {
    let finish: (value: null) => void = () => undefined
    const unload = vi.fn(
      () =>
        new Promise<null>((resolve) => {
          finish = resolve
        }),
    )
    render(<LoadedNow api={api({ unload })} models={[]} />)
    const button = rowButton('mine:4b')
    fireEvent.click(button)
    fireEvent.click(button)
    expect(unload).toHaveBeenCalledTimes(1)
    fireEvent.contextMenu(row('theirs:9b'))
    const item = screen.getByRole<HTMLButtonElement>('menuitem', { name: 'Unload' })
    expect(item.disabled).toBe(true)
    fireEvent.click(item)
    expect(screen.queryByRole('alertdialog')).toBeNull()
    finish(null)
    await waitFor(() => {
      expect(rowButton('mine:4b').textContent).toBe('Unload')
    })
  })
})

describe('unload menu and question: focus and dismissal', () => {
  it('returns focus to the row button after Escape on the question', () => {
    render(<LoadedNow api={api()} models={[]} />)
    fireEvent.click(rowButton('theirs:9b'))
    fireEvent.keyDown(screen.getByRole('alertdialog'), { key: 'Escape' })
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(document.activeElement).toBe(rowButton('theirs:9b'))
  })

  it('returns focus after Cancel', () => {
    render(<LoadedNow api={api()} models={[]} />)
    fireEvent.click(rowButton('theirs:9b'))
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Cancel' }))
    expect(document.activeElement).toBe(rowButton('theirs:9b'))
  })

  it('returns focus after the menu is closed with Escape', () => {
    render(<LoadedNow api={api()} models={[]} />)
    fireEvent.contextMenu(row('theirs:9b'))
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
    expect(screen.queryByRole('menu')).toBeNull()
    expect(document.activeElement).toBe(rowButton('theirs:9b'))
  })

  it('returns focus after Unload is confirmed', async () => {
    const props = api()
    render(<LoadedNow api={props} models={[]} />)
    fireEvent.click(rowButton('theirs:9b'))
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Unload' }))
    await waitFor(() => {
      expect(props.unload).toHaveBeenCalledWith('theirs:9b', true)
    })
    await waitFor(() => {
      expect(document.activeElement).toBe(rowButton('theirs:9b'))
    })
  })

  it('closes on a press outside without stealing focus', async () => {
    render(<LoadedNow api={api()} models={[]} />)
    fireEvent.contextMenu(row('theirs:9b'))
    fireEvent.pointerDown(document.body)
    expect(screen.queryByRole('menu')).toBeNull()
    fireEvent.click(rowButton('theirs:9b'))
    const other = rowButton('mine:4b')
    other.focus()
    await waitFor(() => {
      fireEvent.pointerDown(document.body)
      expect(screen.queryByRole('alertdialog')).toBeNull()
    })
    expect(document.activeElement).toBe(other)
  })

  it('closes the menu on Tab and when focus leaves it', () => {
    render(<LoadedNow api={api()} models={[]} />)
    fireEvent.contextMenu(row('theirs:9b'))
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Tab' })
    expect(screen.queryByRole('menu')).toBeNull()
    fireEvent.contextMenu(row('theirs:9b'))
    fireEvent.focusOut(screen.getByRole('menuitem'), { relatedTarget: rowButton('mine:4b') })
    expect(screen.queryByRole('menu')).toBeNull()
  })
})

describe('unload menu: keyboard and stale ownership', () => {
  it('opens under the row for the menu key, and at the pointer for a right-click', () => {
    render(<LoadedNow api={api()} models={[]} />)
    const target = row('theirs:9b')
    vi.spyOn(target, 'getBoundingClientRect').mockReturnValue({
      left: 30,
      bottom: 90,
    } as DOMRect)
    fireEvent.contextMenu(target)
    expect(screen.getByRole('menu').getAttribute('style')).toContain('left: 30px; top: 90px')
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
    fireEvent.contextMenu(target, { clientX: 100, clientY: 120, detail: 1 })
    expect(screen.getByRole('menu').getAttribute('style')).toContain('left: 100px; top: 120px')
  })

  it('shows the question when the core says another app loaded it after all', async () => {
    const unload = vi
      .fn()
      .mockResolvedValueOnce({ needsConfirm: true, message: 'Another app loaded mine:4b.' })
    render(<LoadedNow api={api({ unload })} models={[]} />)
    fireEvent.click(rowButton('mine:4b'))
    const dialog = await screen.findByRole('alertdialog')
    expect(dialog.textContent).toContain('Unload mine:4b?')
    expect(screen.queryByRole('alert')).toBeNull()
  })
})
