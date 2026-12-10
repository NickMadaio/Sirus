// @vitest-environment happy-dom
import type { SetupModels } from '@sirus/app-api'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SuggestedSection, type SuggestedApi } from './suggested.js'

afterEach(cleanup)

const starterSet: NonNullable<SetupModels['starterSet']> = {
  memoryGb: 16,
  label: 'Example suggestions.',
  models: [
    {
      name: 'qwen3.5:4b',
      approxGb: 3.4,
      role: 'small',
      kind: 'chat',
      note: 'A good everyday model.',
      fit: 'comfortable',
      installed: false,
      pullCommand: 'ollama pull qwen3.5:4b',
    },
  ],
}

function api(): SuggestedApi {
  return {
    setup: {
      models: vi.fn(() =>
        Promise.resolve({ runtimes: [], models: [], starterSet, probing: false }),
      ),
    },
    pullModel: vi.fn(() => Promise.resolve({ status: 'pulling' as const })),
    pullInfo: vi.fn(() => Promise.resolve({ status: 'done' as const })),
    cancelPull: vi.fn(() => Promise.resolve({ status: 'idle' as const })),
  }
}

describe('Settings › Suggested models', () => {
  it('shows the suggestions and pulls on Get it, then tells the page', async () => {
    const a = api()
    const onChanged = vi.fn()
    render(<SuggestedSection api={a} onChanged={onChanged} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Get qwen3.5:4b' }))
    await waitFor(() => {
      expect(onChanged).toHaveBeenCalled()
    })
    expect(a.pullModel).toHaveBeenCalledWith('qwen3.5:4b')
  })

  it('shows nothing when the core has no suggestions (no runtime)', async () => {
    const a = api()
    a.setup.models = vi.fn(() => Promise.resolve({ runtimes: [], models: [], probing: false }))
    const { container } = render(<SuggestedSection api={a} />)
    await waitFor(() => {
      expect(a.setup.models).toHaveBeenCalled()
    })
    expect(container.textContent).toBe('')
  })
})
