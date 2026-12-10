// @vitest-environment happy-dom
import { AppApiError, type BuiltinModelInfo } from '@sirus/app-api'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { BuiltinRow } from './BuiltinRow.js'

afterEach(cleanup)

const builtin: BuiltinModelInfo = {
  name: 'built:2b',
  approxGb: 2.7,
  numCtx: 8192,
  installed: false,
  loaded: false,
}

function client(overrides: Record<string, unknown> = {}) {
  return {
    pullModel: vi.fn(() => Promise.resolve({ status: 'pulling' as const, model: 'built:2b' })),
    pullInfo: vi.fn(() => Promise.resolve({ status: 'done' as const, model: 'built:2b' })),
    loadModel: vi.fn(() =>
      Promise.resolve({ model: 'built:2b', numCtx: 8192, status: 'loaded' as const }),
    ),
    cancelPull: vi.fn(() => Promise.resolve({ status: 'idle' as const })),
    ...overrides,
  }
}

describe('BuiltinRow', () => {
  it('offers a download with its size, and downloads nothing until clicked', () => {
    const c = client()
    render(<BuiltinRow client={c} builtin={builtin} reload={vi.fn()} />)
    expect(screen.getByRole('button', { name: 'Get it (~2.7 GB)' })).toBeTruthy()
    expect(c.pullModel).not.toHaveBeenCalled()
  })

  it('downloads on the click, then loads the model, then reloads the step', async () => {
    const c = client()
    const reload = vi.fn()
    render(<BuiltinRow client={c} builtin={builtin} reload={reload} />)
    fireEvent.click(screen.getByRole('button', { name: /Get it/ }))
    await waitFor(
      () => {
        expect(c.loadModel).toHaveBeenCalledWith({ model: 'built:2b', numCtx: 8192 })
      },
      { timeout: 3000 },
    )
    expect(c.pullModel).toHaveBeenCalledTimes(1)
    await waitFor(() => {
      expect(reload).toHaveBeenCalled()
    })
  })

  it('shows a Cancel button while downloading, and cancelling asks the core to stop', async () => {
    const c = client({
      pullInfo: () =>
        Promise.resolve({ status: 'pulling' as const, model: 'built:2b', completedBytes: 1 }),
    })
    render(<BuiltinRow client={c} builtin={builtin} reload={vi.fn()} />)
    expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /Get it/ }))
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }))
    expect(c.cancelPull).toHaveBeenCalledTimes(1)
  })

  it('says why a model that was fetched could not be loaded', async () => {
    const c = client({
      loadModel: () =>
        Promise.reject(new AppApiError('wont_fit', 'It needs 4 GB, 1 GB is free.', 409)),
    })
    render(<BuiltinRow client={c} builtin={builtin} reload={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: /Get it/ }))
    await waitFor(
      () => {
        expect(screen.getByRole('alert').textContent).toMatch(/1 GB is free/)
      },
      { timeout: 3000 },
    )
  })

  it('shows a failed download and does not try to load', async () => {
    const c = client({
      pullModel: () =>
        Promise.reject(new AppApiError('provider_unreachable', 'Ollama is not running.', 503)),
    })
    render(<BuiltinRow client={c} builtin={builtin} reload={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: /Get it/ }))
    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toMatch(/not running/)
    })
    expect(c.loadModel).not.toHaveBeenCalled()
  })

  it('offers to load a model that is installed but not in memory', async () => {
    const c = client()
    render(<BuiltinRow client={c} builtin={{ ...builtin, installed: true }} reload={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Load it' }))
    await waitFor(() => {
      expect(c.loadModel).toHaveBeenCalled()
    })
    expect(c.pullModel).not.toHaveBeenCalled()
  })

  it('shows Ready when it is installed and loaded', () => {
    render(
      <BuiltinRow
        client={client()}
        builtin={{ ...builtin, installed: true, loaded: true }}
        reload={vi.fn()}
      />,
    )
    expect(screen.getByText('Ready')).toBeTruthy()
    expect(screen.queryByRole('button')).toBeNull()
  })
})
