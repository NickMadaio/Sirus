// @vitest-environment happy-dom
import type { AppClient, SetupProbeBody, SetupProbeResult } from '@sirus/app-api'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/preact'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createMockCore } from '../mock/mock-core.js'
import { ModelsStep } from './ModelsStep.js'

afterEach(cleanup)

interface Deferred {
  readonly promise: Promise<SetupProbeResult>
  readonly resolve: (value: SetupProbeResult) => void
  readonly reject: (error: Error) => void
}

function deferred(): Deferred {
  let resolve: Deferred['resolve'] = () => undefined
  let reject: Deferred['reject'] = () => undefined
  const promise = new Promise<SetupProbeResult>((ok, fail) => {
    resolve = ok
    reject = fail
  })
  return { promise, resolve, reject }
}

/** A mock core whose named-model probe answers when the test says so. */
function clientWith(probe: AppClient['setup']['probe']): AppClient {
  const core = createMockCore({ speed: Infinity, setup: 'fresh' })
  const original = (body?: SetupProbeBody): Promise<SetupProbeResult> => core.setup.probe(body)
  return {
    ...core,
    setup: {
      ...core.setup,
      probe: (body) => (body?.model === undefined ? original(body) : probe(body)),
    },
  }
}

const rowOf = (name: string): HTMLElement => screen.getByText(name).closest('li') as HTMLElement

describe('probing a model in setup', () => {
  it('answers the click at once: the row shows Probing and its button is disabled', async () => {
    const pending = deferred()
    render(<ModelsStep client={clientWith(() => pending.promise)} />)
    await screen.findByText('gemma3:12b')
    fireEvent.click(within(rowOf('gemma3:12b')).getByRole('button', { name: 'Probe' }))
    const busy = await within(rowOf('gemma3:12b')).findByRole('button', { name: /Probing/ })
    expect(busy.hasAttribute('disabled')).toBe(true)
    pending.resolve({ status: 'started', message: 'Probing gemma3:12b.', started: ['gemma3:12b'] })
    await waitFor(() => {
      expect(within(rowOf('gemma3:12b')).queryByRole('button', { name: /Probing/ })).toBeNull()
    })
  })

  it('asks for the yes inside the row, then says the model is loading first', async () => {
    const probe = vi
      .fn<AppClient['setup']['probe']>()
      .mockResolvedValueOnce({
        status: 'needs_consent',
        message: 'gemma3:12b is not loaded. Loading it would use 7 GB.',
        started: [],
      })
      .mockImplementationOnce(() => deferred().promise)
    render(<ModelsStep client={clientWith(probe)} />)
    await screen.findByText('gemma3:12b')
    fireEvent.click(within(rowOf('gemma3:12b')).getByRole('button', { name: 'Probe' }))
    const ask = await within(rowOf('gemma3:12b')).findByRole('group', {
      name: 'Load a model to probe it?',
    })
    expect(ask.textContent).toContain('is not loaded')
    fireEvent.click(within(ask).getByRole('button', { name: 'Load it and probe' }))
    expect(await within(rowOf('gemma3:12b')).findByText(/loading the model first/i)).toBeTruthy()
    expect(probe).toHaveBeenLastCalledWith({ model: 'gemma3:12b', allowLoad: true })
  })

  it('says what happened when a probe starts, and when there is nothing to do', async () => {
    const probe = vi.fn<AppClient['setup']['probe']>().mockResolvedValue({
      status: 'nothing_to_do',
      message: 'No loaded model needs probing.',
      started: [],
    })
    render(<ModelsStep client={clientWith(probe)} />)
    await screen.findByText('gemma3:12b')
    fireEvent.click(within(rowOf('gemma3:12b')).getByRole('button', { name: 'Probe' }))
    expect(await screen.findByText('No loaded model needs probing.')).toBeTruthy()
  })

  it('shows a refusal and a failed request as readable errors, and lets the user retry', async () => {
    const probe = vi
      .fn<AppClient['setup']['probe']>()
      .mockResolvedValueOnce({ status: 'refused', message: 'Not enough memory.', started: [] })
      .mockRejectedValueOnce(new Error('The core went away.'))
    render(<ModelsStep client={clientWith(probe)} />)
    await screen.findByText('gemma3:12b')
    fireEvent.click(within(rowOf('gemma3:12b')).getByRole('button', { name: 'Probe' }))
    expect((await screen.findByRole('alert')).textContent).toContain('Not enough memory.')
    fireEvent.click(within(rowOf('gemma3:12b')).getByRole('button', { name: 'Probe' }))
    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toContain('The core went away.')
    })
    expect(within(rowOf('gemma3:12b')).getByRole('button', { name: 'Probe' })).toBeTruthy()
  })
})

describe('the orchestrator tile in the models step', () => {
  it('offers the decision model with a Get it button, and downloads nothing before the click', async () => {
    const core = createMockCore({ speed: Infinity, setup: 'fresh' })
    const pull = vi.spyOn(core, 'pullModel')
    render(<ModelsStep client={core} />)
    expect(await screen.findByText("SIRUS's orchestrator (tev1:0.8b)")).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Get it (~830 MB)' })).toBeTruthy()
    expect(pull).not.toHaveBeenCalled()
  })
})
