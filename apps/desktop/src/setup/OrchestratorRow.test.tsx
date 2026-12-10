// @vitest-environment happy-dom
import type { OrchestratorOffer } from '@sirus/app-api'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { OrchestratorRow } from './OrchestratorRow.js'

afterEach(cleanup)

const offer: OrchestratorOffer = { name: 'tev1:0.8b', approxMb: 830, installed: false }

function client(overrides: Record<string, unknown> = {}) {
  return {
    pullModel: vi.fn(() => Promise.resolve({ status: 'pulling' as const, model: 'tev1:0.8b' })),
    pullInfo: vi.fn(() => Promise.resolve({ status: 'done' as const, model: 'tev1:0.8b' })),
    cancelPull: vi.fn(() => Promise.resolve({ status: 'idle' as const })),
    ...overrides,
  }
}

describe('OrchestratorRow', () => {
  it('names the model and offers a download with its size, fetching nothing yet', () => {
    const c = client()
    render(<OrchestratorRow client={c} offer={offer} reload={vi.fn()} />)
    expect(screen.getByText("SIRUS's orchestrator (tev1:0.8b)")).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Get it (~830 MB)' })).toBeTruthy()
    expect(c.pullModel).not.toHaveBeenCalled()
  })

  it('downloads on the click and reloads the step when done', async () => {
    const c = client()
    const reload = vi.fn()
    render(<OrchestratorRow client={c} offer={offer} reload={reload} />)
    fireEvent.click(screen.getByRole('button', { name: /Get it/ }))
    await waitFor(
      () => {
        expect(reload).toHaveBeenCalled()
      },
      { timeout: 3000 },
    )
    expect(c.pullModel).toHaveBeenCalledWith('tev1:0.8b')
  })

  it('shows Cancel while it downloads, and says when it failed', async () => {
    const c = client({
      pullModel: vi.fn(() =>
        Promise.resolve({ status: 'pulling' as const, model: 'tev1:0.8b', completedBytes: 1 }),
      ),
      pullInfo: vi.fn(() =>
        Promise.resolve({ status: 'error' as const, error: 'The download did not finish.' }),
      ),
    })
    render(<OrchestratorRow client={c} offer={offer} reload={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: /Get it/ }))
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }))
    expect(c.cancelPull).toHaveBeenCalled()
    expect((await screen.findByRole('alert', {}, { timeout: 3000 })).textContent).toBe(
      'The download did not finish.',
    )
  })

  it('says Ready, with no button, once installed', () => {
    render(
      <OrchestratorRow client={client()} offer={{ ...offer, installed: true }} reload={vi.fn()} />,
    )
    expect(screen.getByText('Ready')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Get it/ })).toBeNull()
  })
})
