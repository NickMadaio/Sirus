// @vitest-environment happy-dom
import type { PullInfo, StarterSet } from '@sirus/app-api'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/preact'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SuggestedModels } from './SuggestedModels.js'

afterEach(cleanup)

const model = (name: string, extra: Record<string, unknown> = {}) => ({
  name,
  approxGb: 3.4,
  role: 'small' as const,
  kind: 'chat' as const,
  note: 'A good everyday model.',
  fit: 'comfortable' as const,
  installed: false,
  pullCommand: `ollama pull ${name}`,
  ...extra,
})

const set: StarterSet = {
  memoryGb: 16,
  label: 'Example suggestions.',
  models: [
    model('qwen3.5:4b'),
    model('qwen3.5:9b', { fit: 'tight', approxGb: 6.6 }),
    model('qwen2.5-coder:7b', { kind: 'coder', installed: true }),
  ],
}

function client() {
  const out: {
    pullModel: ReturnType<typeof vi.fn<() => Promise<PullInfo>>>
    pullInfo: ReturnType<typeof vi.fn<() => Promise<PullInfo>>>
    cancelPull: ReturnType<typeof vi.fn<() => Promise<PullInfo>>>
  } = {
    pullModel: vi.fn(() => Promise.resolve({ status: 'pulling' as const, model: 'qwen3.5:4b' })),
    pullInfo: vi.fn(() => Promise.resolve({ status: 'done' as const, model: 'qwen3.5:4b' })),
    cancelPull: vi.fn(() => Promise.resolve({ status: 'idle' as const })),
  }
  return out
}

const rowOf = (name: string): HTMLElement => screen.getByText(name).closest('li') as HTMLElement

describe('SuggestedModels', () => {
  it('lists size, what each is good for and the fit, and downloads nothing yet', () => {
    const c = client()
    render(<SuggestedModels client={c} set={set} reload={vi.fn()} />)
    expect(within(rowOf('qwen3.5:9b')).getByText(/A tight fit/)).toBeTruthy()
    expect(within(rowOf('qwen3.5:4b')).getByText(/Runs comfortably/)).toBeTruthy()
    expect(within(rowOf('qwen2.5-coder:7b')).getByText(/Code/)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Get qwen3.5:4b' })).toBeTruthy()
    expect(c.pullModel).not.toHaveBeenCalled()
  })

  it('marks an installed model and offers no button for it', () => {
    render(<SuggestedModels client={client()} set={set} reload={vi.fn()} />)
    const row = rowOf('qwen2.5-coder:7b')
    expect(within(row).getByText('Installed')).toBeTruthy()
    expect(within(row).queryByRole('button')).toBeNull()
  })

  it('pulls on the click, then reloads the lists', async () => {
    const c = client()
    const reload = vi.fn()
    render(<SuggestedModels client={c} set={set} reload={reload} />)
    fireEvent.click(screen.getByRole('button', { name: 'Get qwen3.5:4b' }))
    await waitFor(() => {
      expect(reload).toHaveBeenCalled()
    })
    expect(c.pullModel).toHaveBeenCalledWith('qwen3.5:4b')
  })

  it('shows progress with Cancel while downloading, and Cancel calls the core', async () => {
    const c = client()
    c.pullInfo = vi.fn(() => new Promise(() => undefined))
    render(<SuggestedModels client={c} set={set} reload={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Get qwen3.5:4b' }))
    const cancel = await within(rowOf('qwen3.5:4b')).findByRole('button', { name: 'Cancel' })
    expect(screen.getByRole('button', { name: 'Get qwen3.5:9b' }).hasAttribute('disabled')).toBe(
      true,
    )
    fireEvent.click(cancel)
    expect(c.cancelPull).toHaveBeenCalled()
  })

  it('says why a download failed', async () => {
    const c = client()
    c.pullInfo = vi.fn(() => Promise.resolve({ status: 'error' as const, error: 'No space left.' }))
    render(<SuggestedModels client={c} set={set} reload={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Get qwen3.5:4b' }))
    expect((await screen.findByRole('alert')).textContent).toContain('No space left.')
  })
})
