// @vitest-environment happy-dom
import type { ModelSummary, SystemMemory } from '@sirus/app-api'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact'
import { h } from 'preact'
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
const caps = { tools: true, vision: false, thinking: false, embedding: false }
const idle = (name: string, loadFit?: ModelSummary['loadFit']): ModelSummary => ({
  name,
  sizeBytes: 3 * GIB,
  capabilities: caps,
  loaded: false,
  ownedBySirus: false,
  ...(loadFit === undefined ? {} : { loadFit }),
})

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

  it('offers Unload only for the model SIRUS loaded', async () => {
    const props = api()
    render(<LoadedNow api={props} models={[]} />)
    expect(screen.getAllByRole('button', { name: 'Unload' })).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: 'Unload' }))
    await waitFor(() => {
      expect(props.unload).toHaveBeenCalledWith('mine:4b')
    })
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
})
