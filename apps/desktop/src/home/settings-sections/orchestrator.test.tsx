// @vitest-environment happy-dom
import type { OrchestratorInfo, PullInfo, Settings } from '@sirus/app-api'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { OrchestratorSection, type OrchestratorApi } from './orchestrator.js'

afterEach(cleanup)

const settings: Settings = {
  runtime: { kind: 'ollama', baseUrl: 'http://127.0.0.1:11434' },
  search: { ddgs: true },
  shortcut: 'Control+Option+Space',
  workspaceRoots: [],
}
const missing: OrchestratorInfo = {
  enabled: false,
  supported: true,
  model: 'tev1:0.8b',
  approxMb: 830,
  installed: false,
  choices: [
    { name: 'tev1:0.8b', approxMb: 830 },
    { name: 'tev1:4b', approxMb: 4400 },
  ],
}
const installed: OrchestratorInfo = { ...missing, installed: true, enabled: true }

function apiFor(info: OrchestratorInfo, patch: Partial<OrchestratorApi> = {}): OrchestratorApi {
  return {
    orchestrator: vi.fn(() => Promise.resolve(info)),
    testOrchestrator: vi.fn(() => Promise.reject(new Error('unused'))),
    pullModel: vi.fn(() => Promise.reject(new Error('unused'))),
    pullInfo: vi.fn(() => Promise.reject(new Error('unused'))),
    cancelPull: vi.fn(() => Promise.resolve({ status: 'idle' as const })),
    ...patch,
  }
}

function draw(api: OrchestratorApi, draft: Settings = settings) {
  const onChange = vi.fn()
  const props = {
    draft,
    onChange,
    api,
    models: [],
    roots: '',
    onRoots: vi.fn(),
    inShell: false,
    claimOwner: null,
  }
  render(<OrchestratorSection {...props} />)
  return { onChange }
}

describe('OrchestratorSection', () => {
  it('shows the model, that it is not installed, and a Get it button with the size', async () => {
    draw(apiFor(missing))
    expect((await screen.findAllByText('tev1:0.8b')).length).toBeGreaterThan(0)
    expect(screen.getByText('Not installed')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Get it (~830 MB)' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Test' })).toBeNull()
  })

  it('follows the model: on when installed and the setting is unset, until the user says otherwise', async () => {
    const { onChange } = draw(apiFor(installed))
    const box = await screen.findByRole<HTMLInputElement>('checkbox', { name: /Orchestrator mode/ })
    await waitFor(() => {
      expect(box.checked).toBe(true)
    })
    fireEvent.click(box)
    expect(onChange).toHaveBeenCalledWith({ ...settings, orchestrator: false })
  })

  it('honours a saved off even when the model is installed', async () => {
    draw(apiFor(installed), { ...settings, orchestrator: false })
    const box = await screen.findByRole<HTMLInputElement>('checkbox', { name: /Orchestrator mode/ })
    expect(box.checked).toBe(false)
  })

  it('downloads only on the click, shows progress, and offers Cancel', async () => {
    const pulling: PullInfo = {
      status: 'pulling',
      model: 'tev1:0.8b',
      completedBytes: 100,
      totalBytes: 830,
    }
    let polls = 0
    const api = apiFor(missing, {
      pullModel: vi.fn(() => Promise.resolve(pulling)),
      pullInfo: vi.fn(() => {
        polls += 1
        return Promise.resolve(
          polls < 2 ? pulling : { status: 'done' as const, model: 'tev1:0.8b' },
        )
      }),
    })
    draw(api)
    const get = await screen.findByRole('button', { name: /Get it/ })
    expect(api.pullModel).not.toHaveBeenCalled()
    fireEvent.click(get)
    expect(await screen.findByRole('button', { name: 'Cancel' })).toBeTruthy()
    expect(api.pullModel).toHaveBeenCalledWith('tev1:0.8b')
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(api.cancelPull).toHaveBeenCalled()
    await waitFor(
      () => {
        expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull()
      },
      { timeout: 4000 },
    )
  })

  it('shows a failed download in place', async () => {
    const api = apiFor(missing, {
      pullModel: vi.fn(() =>
        Promise.resolve({ status: 'error' as const, error: 'No disk space.' }),
      ),
    })
    draw(api)
    fireEvent.click(await screen.findByRole('button', { name: /Get it/ }))
    expect((await screen.findByRole('alert')).textContent).toBe('No disk space.')
  })

  it('runs one sample decision on Test and says what it chose', async () => {
    const pick = { choice: 'research', confidence: 0.82 }
    const api = apiFor(installed, {
      testOrchestrator: vi.fn(() =>
        Promise.resolve({
          ok: true as const,
          model: 'tev1:0.8b',
          sample: 's',
          skill: pick,
          role: { choice: 'standard', confidence: 0.7 },
          clarify: false,
          ms: 210,
        }),
      ),
    })
    draw(api)
    fireEvent.click(await screen.findByRole('button', { name: 'Test' }))
    expect((await screen.findByRole('status')).textContent).toContain('chose research (82%)')
  })

  it('says why a test failed', async () => {
    const api = apiFor(installed, {
      testOrchestrator: vi.fn(() => Promise.reject(new Error('The core is not answering.'))),
    })
    draw(api)
    fireEvent.click(await screen.findByRole('button', { name: 'Test' }))
    expect((await screen.findByRole('status')).textContent).toBe('The core is not answering.')
  })

  it('says it needs Ollama on another runtime, with no download button', async () => {
    draw(apiFor({ ...missing, supported: false }))
    expect(await screen.findByText('Needs Ollama')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Get it/ })).toBeNull()
  })

  it('says it runs on this Mac only, and shows the auto state until a choice is saved', async () => {
    draw(apiFor(installed))
    expect(await screen.findByText(/Runs on your Mac only/)).toBeTruthy()
    expect(screen.getByText('Auto (on when installed)')).toBeTruthy()
  })

  it('says Ollama is too old, with no Test', async () => {
    draw(apiFor({ ...installed, needsNewerOllama: true }))
    expect(await screen.findByText('Needs Ollama 0.35+')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Test' })).toBeNull()
  })

  it('says why an installed model is not working', async () => {
    draw(apiFor({ ...installed, note: 'There is not enough free memory for tev1:0.8b.' }))
    expect((await screen.findByRole('note')).textContent).toContain('not enough free memory')
  })

  it('offers the 4b as a choice only, and clears it to go back to the default', async () => {
    const { onChange } = draw(apiFor(missing))
    const large = await screen.findByRole<HTMLInputElement>('radio', { name: /tev1:4b/ })
    expect(screen.getByRole<HTMLInputElement>('radio', { name: /tev1:0\.8b/ }).checked).toBe(true)
    fireEvent.click(large)
    expect(onChange).toHaveBeenCalledWith({ ...settings, decisionModel: 'tev1:4b' })
  })

  it('returns to the default model by dropping the choice', async () => {
    const { onChange } = draw(apiFor(missing), { ...settings, decisionModel: 'tev1:4b' })
    const small = await screen.findByRole<HTMLInputElement>('radio', { name: /tev1:0\.8b/ })
    fireEvent.click(small)
    expect(onChange).toHaveBeenCalledWith(settings)
  })
})
