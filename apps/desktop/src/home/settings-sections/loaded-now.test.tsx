// @vitest-environment happy-dom
import type { MemoryModel, ModelSummary, SystemMemory } from '@sirus/app-api'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/preact'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { LoadedNow } from './loaded-now.js'
import type { ModelsApi } from './types.js'

afterEach(cleanup)

const GIB = 1024 ** 3
const memory: SystemMemory = {
  totalBytes: 32 * GIB,
  availableBytes: 10 * GIB,
  gpuBudgetBytes: 21 * GIB,
  marginBytes: 1.5 * GIB,
  sirusBytes: 4 * GIB,
  otherBytes: 8 * GIB,
  loaded: [
    {
      name: 'mine:4b',
      sizeBytes: 4 * GIB,
      vramBytes: 4 * GIB,
      contextLength: 8192,
      expiresAt: '2026-12-09T10:30:00.000Z',
      owner: 'sirus',
    },
    {
      name: 'theirs:9b',
      sizeBytes: 8 * GIB,
      vramBytes: 8 * GIB,
      contextLength: 16384,
      expiresAt: '2026-12-09T10:30:00.000Z',
      owner: 'other',
    },
  ],
}
const MINE_TOO: MemoryModel = {
  name: 'mine2:2b',
  sizeBytes: 2 * GIB,
  vramBytes: 2 * GIB,
  contextLength: 8192,
  expiresAt: '2026-12-09T10:30:00.000Z',
  owner: 'sirus',
}
const caps = { tools: true, vision: false, thinking: false, embedding: false }
const idle = (name: string, loadFit?: ModelSummary['loadFit']): ModelSummary => ({
  name,
  sizeBytes: 3 * GIB,
  capabilities: caps,
  loaded: false,
  ownedBySirus: false,
  ...(loadFit === undefined ? {} : { loadFit }),
})

function unloadButton(index: number): HTMLElement {
  const button = screen.getAllByRole('button', { name: 'Unload' })[index]
  if (button === undefined) throw new Error(`no Unload button ${String(index)}`)
  return button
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

describe('LoadedNow', () => {
  it('shows the memory bar and who loaded each model', () => {
    render(<LoadedNow api={api()} models={[]} />)
    expect(screen.getByRole('img', { name: /Memory: SIRUS/ })).toBeTruthy()
    expect(screen.getByText('mine:4b')).toBeTruthy()
    expect(screen.getByText(/Loaded by SIRUS/)).toBeTruthy()
    expect(screen.getAllByText('Loaded by another app').length).toBeGreaterThan(0)
  })

  it("offers Unload on every loaded model, SIRUS's own first", async () => {
    const props = api({ memory: { ...memory, loaded: [...memory.loaded].reverse() } })
    render(<LoadedNow api={props} models={[]} />)
    const buttons = screen.getAllByRole('button', { name: 'Unload' })
    expect(buttons).toHaveLength(2)
    expect(
      within(screen.getByRole('list', { name: 'Loaded models' })).getAllByRole('listitem')[0]
        ?.textContent,
    ).toContain('mine:4b')
    fireEvent.click(unloadButton(0))
    await waitFor(() => {
      expect(props.unload).toHaveBeenCalledWith('mine:4b', false)
    })
  })

  it("asks once before unloading another app's model, and unloads on Unload", async () => {
    const props = api()
    render(<LoadedNow api={props} models={[]} />)
    fireEvent.click(unloadButton(1))
    expect(props.unload).not.toHaveBeenCalled()
    const dialog = screen.getByRole('alertdialog')
    expect(dialog.textContent).toContain('Loaded by another app. Unloading frees its memory')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Unload' }))
    await waitFor(() => {
      expect(props.unload).toHaveBeenCalledExactlyOnceWith('theirs:9b', true)
    })
  })

  it('does nothing when the question is cancelled', () => {
    const props = api()
    render(<LoadedNow api={props} models={[]} />)
    fireEvent.click(unloadButton(1))
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Cancel' }))
    expect(props.unload).not.toHaveBeenCalled()
  })

  it('opens an Unload menu on right-click', () => {
    const props = api()
    render(<LoadedNow api={props} models={[]} />)
    fireEvent.contextMenu(screen.getByText('theirs:9b').closest('li') as HTMLElement)
    fireEvent.click(screen.getByRole('menuitem', { name: 'Unload' }))
    expect(screen.getByRole('alertdialog').textContent).toContain('Unload theirs:9b?')
  })

  it("unloads every model after one question, another app's included", async () => {
    const props = api()
    render(<LoadedNow api={props} models={[]} />)
    fireEvent.click(screen.getByRole('button', { name: 'Unload every model' }))
    expect(props.unload).not.toHaveBeenCalled()
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Unload' }))
    await waitFor(() => {
      expect(props.unload).toHaveBeenCalledTimes(2)
    })
    expect(vi.mocked(props.unload).mock.calls).toEqual([
      ['mine:4b', true],
      ['theirs:9b', true],
    ])
  })

  it('loads an installed model that fits', async () => {
    const props = api()
    render(
      <LoadedNow api={props} models={[idle('small:2b', { needsBytes: 4 * GIB, fits: true })]} />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Load small:2b' }))
    await waitFor(() => {
      expect(props.load).toHaveBeenCalledWith('small:2b')
    })
  })

  it("says a model won't fit and does not offer to load it", () => {
    const props = api()
    render(
      <LoadedNow api={props} models={[idle('huge:70b', { needsBytes: 60 * GIB, fits: false })]} />,
    )
    const button = screen.getByRole('button', { name: /won't fit/ })
    expect((button as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(button)
    expect(props.load).not.toHaveBeenCalled()
  })

  it('shows a refusal in words', async () => {
    const props = api({ load: () => Promise.resolve('It needs 9 GB, but only 3 GB is free.') })
    render(<LoadedNow api={props} models={[idle('small:2b')]} />)
    fireEvent.click(screen.getByRole('button', { name: 'Load small:2b' }))
    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toMatch(/only 3 GB is free/)
    })
  })

  it('asks for memory when it opens, and says so while it waits', () => {
    const props = api({ memory: null })
    render(<LoadedNow api={props} models={[]} />)
    expect(props.refresh).toHaveBeenCalled()
    expect(screen.getByText('Checking memory…')).toBeTruthy()
  })

  it('says nothing is loaded when nothing is', () => {
    render(<LoadedNow api={api({ memory: { ...memory, loaded: [] } })} models={[]} />)
    expect(screen.getByText('Nothing is loaded right now.')).toBeTruthy()
  })

  it('asks again for memory after an unload, so the list is the truth', async () => {
    const props = api()
    render(<LoadedNow api={props} models={[]} />)
    const before = vi.mocked(props.refresh).mock.calls.length
    fireEvent.click(unloadButton(0))
    await waitFor(() => {
      expect(vi.mocked(props.refresh).mock.calls.length).toBeGreaterThan(before)
    })
  })

  it('unloads every model SIRUS loaded in one click, and never another app’s', async () => {
    const two: SystemMemory = {
      ...memory,
      loaded: [...memory.loaded, MINE_TOO],
    }
    const props = api({ memory: two })
    render(<LoadedNow api={props} models={[]} />)
    fireEvent.click(screen.getByRole('button', { name: 'Unload all SIRUS models' }))
    await waitFor(() => {
      expect(props.unload).toHaveBeenCalledTimes(2)
    })
    expect(
      vi
        .mocked(props.unload)
        .mock.calls.map(([name]) => name)
        .sort(),
    ).toEqual(['mine2:2b', 'mine:4b'])
    expect(props.unload).not.toHaveBeenCalledWith('theirs:9b', expect.anything())
  })

  it('says which model would not unload, and still tries the rest', async () => {
    const two: SystemMemory = {
      ...memory,
      loaded: [...memory.loaded, MINE_TOO],
    }
    const unload = vi.fn((name: string) =>
      Promise.resolve(name === 'mine:4b' ? 'It is answering a chat right now.' : null),
    )
    render(<LoadedNow api={api({ memory: two, unload })} models={[]} />)
    fireEvent.click(screen.getByRole('button', { name: 'Unload all SIRUS models' }))
    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toMatch(/mine:4b.*answering a chat/)
    })
    expect(unload).toHaveBeenCalledWith('mine2:2b', false)
  })

  it('has no unload-all-SIRUS when SIRUS loaded nothing, but still unload-every', () => {
    const none: SystemMemory = {
      ...memory,
      loaded: memory.loaded.filter((m) => m.owner === 'other'),
    }
    render(<LoadedNow api={api({ memory: none })} models={[]} />)
    expect(screen.queryByRole('button', { name: 'Unload all SIRUS models' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Unload every model' })).toBeTruthy()
  })
})
