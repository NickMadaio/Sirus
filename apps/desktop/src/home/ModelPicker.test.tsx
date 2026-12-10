// @vitest-environment happy-dom
import type { ModelSummary } from '@sirus/app-api'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact'
import { h } from 'preact'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ModelPicker } from './ModelPicker.js'

afterEach(cleanup)

const GIB = 1024 ** 3
const base = {
  capabilities: { tools: true, vision: false, thinking: false, embedding: false },
  ownedBySirus: false,
} as const

const models: readonly ModelSummary[] = [
  { ...base, name: 'hot:4b', sizeBytes: 3 * GIB, loaded: true, contextLength: 8192 },
  {
    ...base,
    name: 'cold:2b',
    sizeBytes: 2 * GIB,
    loaded: false,
    loadFit: { needsBytes: 5 * GIB, fits: true },
  },
  {
    ...base,
    name: 'huge:70b',
    sizeBytes: 40 * GIB,
    loaded: false,
    loadFit: { needsBytes: 50 * GIB, fits: false },
  },
]

function open(onLoad?: (name: string) => Promise<string | null>, onChange = vi.fn()) {
  render(h(ModelPicker, { models, value: 'hot:4b', onChange, onLoad }))
  fireEvent.click(screen.getByRole('button', { name: /Model:/ }))
  return onChange
}

describe('ModelPicker memory hints', () => {
  it('shows the size and whether an unloaded model fits', () => {
    open(vi.fn())
    expect(screen.getByText(/needs ~.*fits$/)).toBeTruthy()
    expect(screen.getByText(/won't fit now/)).toBeTruthy()
  })

  it('offers a Load button on unloaded models only, when it can load', () => {
    open(vi.fn())
    expect(screen.getByRole('button', { name: 'Load cold:2b' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Load hot:4b' })).toBeNull()
  })

  it("disables Load for a model that won't fit", () => {
    open(vi.fn())
    const button = screen.getByRole('button', { name: /huge:70b won't fit/ })
    expect((button as HTMLButtonElement).disabled).toBe(true)
  })

  it('has no Load buttons where there is no core to load with', () => {
    open(undefined)
    expect(screen.queryByRole('button', { name: /^Load / })).toBeNull()
  })

  it('loads without choosing the model, and keeps the list open', async () => {
    const onLoad = vi.fn(() => Promise.resolve(null))
    const onChange = open(onLoad)
    fireEvent.click(screen.getByRole('button', { name: 'Load cold:2b' }))
    await waitFor(() => {
      expect(onLoad).toHaveBeenCalledWith('cold:2b')
    })
    expect(onChange).not.toHaveBeenCalled()
    expect(screen.getByRole('listbox')).toBeTruthy()
  })

  it('shows why a load was refused', async () => {
    open(() => Promise.resolve('It needs 9 GB, but only 3 GB is free.'))
    fireEvent.click(screen.getByRole('button', { name: 'Load cold:2b' }))
    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toMatch(/only 3 GB is free/)
    })
  })

  it('still chooses an unloaded model by its row', () => {
    const onChange = open(vi.fn())
    fireEvent.click(screen.getByRole('option', { name: /cold:2b/ }))
    expect(onChange).toHaveBeenCalledWith('cold:2b')
  })
})
