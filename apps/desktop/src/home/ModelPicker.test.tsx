// @vitest-environment happy-dom
import type { ModelSummary } from '@sirus/app-api'
import { cleanup, fireEvent, render, screen } from '@testing-library/preact'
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

function open(
  onLoad?: (name: string) => void,
  onChange = vi.fn(),
  extra: { loading?: string | null; problem?: string | null; value?: string } = {},
) {
  render(h(ModelPicker, { models, value: extra.value ?? 'hot:4b', onChange, onLoad, ...extra }))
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

  it('loads without choosing the model, and keeps the list open', () => {
    const onLoad = vi.fn()
    const onChange = open(onLoad)
    fireEvent.click(screen.getByRole('button', { name: 'Load cold:2b' }))
    expect(onLoad).toHaveBeenCalledWith('cold:2b')
    expect(onChange).not.toHaveBeenCalled()
    expect(screen.getByRole('listbox')).toBeTruthy()
  })

  it('shows why a load was refused', () => {
    open(vi.fn(), vi.fn(), { problem: 'It needs 9 GB, but only 3 GB is free.' })
    expect(screen.getByRole('alert').textContent).toMatch(/only 3 GB is free/)
  })

  it('shows a spinner and "Loading" on the chip while the chosen model loads', () => {
    render(
      h(ModelPicker, {
        models,
        value: 'cold:2b',
        onChange: vi.fn(),
        onLoad: vi.fn(),
        loading: 'cold:2b',
      }),
    )
    const chip = screen.getByRole('button', { name: 'Loading cold:2b…' })
    expect(chip.textContent).toContain('Loading cold:2b…')
    expect(chip.querySelector('.spinner')).not.toBeNull()
    expect(chip.getAttribute('aria-busy')).toBe('true')
  })

  it('still chooses an unloaded model by its row', () => {
    const onChange = open(vi.fn())
    fireEvent.click(screen.getByRole('option', { name: /cold:2b/ }))
    expect(onChange).toHaveBeenCalledWith('cold:2b')
  })
})

describe('ModelPicker unload', () => {
  const mixed: readonly ModelSummary[] = [
    {
      ...base,
      name: 'mine:4b',
      sizeBytes: 3 * GIB,
      loaded: true,
      ownedBySirus: true,
      contextLength: 8192,
    },
    {
      ...base,
      name: 'theirs:9b',
      sizeBytes: 6 * GIB,
      loaded: true,
      ownedBySirus: false,
      contextLength: 8192,
    },
    { ...base, name: 'idle:2b', sizeBytes: 2 * GIB, loaded: false },
  ]
  const render_ = (extra: Record<string, unknown> = {}, value = 'mine:4b') => {
    const onUnload = vi.fn()
    render(h(ModelPicker, { models: mixed, value, onChange: vi.fn(), onUnload, ...extra }))
    return onUnload
  }

  it('gives an Unload button to a loaded model SIRUS owns, and none to anyone else’s', () => {
    const onUnload = render_()
    fireEvent.click(screen.getByRole('button', { name: /Model:/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Unload mine:4b in the list' }))
    expect(onUnload).toHaveBeenCalledWith('mine:4b')
    expect(screen.queryByRole('button', { name: /Unload theirs:9b/ })).toBeNull()
    expect(screen.queryByRole('button', { name: /Unload idle:2b/ })).toBeNull()
  })

  it('says another app loaded a model that is not SIRUS’s to unload', () => {
    render_()
    fireEvent.click(screen.getByRole('button', { name: /Model:/ }))
    expect(screen.getByText(/loaded by another app/)).toBeTruthy()
  })

  it('keeps the list open and does not choose the model when unloading from a row', () => {
    const onChange = vi.fn()
    render(h(ModelPicker, { models: mixed, value: 'idle:2b', onChange, onUnload: vi.fn() }))
    fireEvent.click(screen.getByRole('button', { name: /Model:/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Unload mine:4b in the list' }))
    expect(onChange).not.toHaveBeenCalled()
    expect(screen.getByRole('listbox')).toBeTruthy()
  })

  it('offers Unload next to the chip for the current model when SIRUS owns it', () => {
    const onUnload = render_()
    fireEvent.click(screen.getByRole('button', { name: 'Unload mine:4b' }))
    expect(onUnload).toHaveBeenCalledWith('mine:4b')
  })

  it('offers nothing at the chip for another app’s model or a model that is not loaded', () => {
    render_({}, 'theirs:9b')
    expect(screen.queryByRole('button', { name: /^Unload / })).toBeNull()
    cleanup()
    render_({}, 'idle:2b')
    expect(screen.queryByRole('button', { name: /^Unload / })).toBeNull()
  })

  it('has no Unload anywhere where there is no core to unload with', () => {
    render(h(ModelPicker, { models: mixed, value: 'mine:4b', onChange: vi.fn() }))
    expect(screen.queryByRole('button', { name: /^Unload/ })).toBeNull()
  })

  it('shows Unloading… while it works, and disables the button', () => {
    render_({ unloading: 'mine:4b' })
    const chip = screen.getByRole('button', { name: 'Unload mine:4b' })
    expect((chip as HTMLButtonElement).disabled).toBe(true)
    expect(chip.textContent).toBe('Unloading…')
  })
})
