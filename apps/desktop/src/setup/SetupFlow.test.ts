// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/preact'
import { h } from 'preact'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AppClient } from '@sirus/app-api'
import { createMockCore } from '../mock/mock-core.js'
import type { MockSetupMode } from '../mock/mock-setup.js'
import { SetupFlow } from './SetupFlow.js'

afterEach(cleanup)

async function draw(mode: MockSetupMode = 'fresh', extra: Partial<Props> = {}) {
  const client = createMockCore({ speed: Infinity, setup: mode })
  const status = await client.setup.status()
  const onExit = vi.fn()
  const onTryIt = vi.fn()
  render(h(SetupFlow, { client, status, rerun: false, onExit, onTryIt, ...extra }))
  return { client, onExit, onTryIt }
}
type Props = Parameters<typeof SetupFlow>[0]

const next = (name: RegExp | string = 'Continue') =>
  fireEvent.click(screen.getByRole('button', { name }))

describe('SetupFlow', () => {
  it('opens on Models with the detected runtime and models', async () => {
    await draw()
    expect(await screen.findByText('Ollama')).toBeTruthy()
    expect(screen.getByRole('heading', { level: 2, name: 'Models' })).toBeTruthy()
    expect(await screen.findByText('qwen3:32b')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Back' }).hasAttribute('disabled')).toBe(true)
    expect(screen.getByRole('list', { name: 'Progress' }).children).toHaveLength(6)
  })

  it('walks every step with Continue, Back and Skip, and ends with Try it', async () => {
    const { client, onTryIt } = await draw()
    await screen.findByText('Ollama')
    next()
    expect(await screen.findByRole('heading', { level: 2, name: 'Brain' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    expect(await screen.findByRole('heading', { level: 2, name: 'Models' })).toBeTruthy()
    next()
    await screen.findByRole('heading', { level: 2, name: 'Brain' })
    next('Skip')
    expect(await screen.findByRole('heading', { level: 2, name: 'Search' })).toBeTruthy()
    next()
    expect(await screen.findByRole('heading', { level: 2, name: 'Accounts' })).toBeTruthy()
    next()
    expect(await screen.findByRole('heading', { level: 2, name: 'Permissions' })).toBeTruthy()
    next()
    expect(await screen.findByRole('heading', { level: 2, name: 'Try it' })).toBeTruthy()
    expect(screen.getByText(/retrieval-augmented generation/)).toBeTruthy()
    // Skip does not mark a step done; Continue does.
    expect((await client.setup.status()).completedSteps).toEqual([
      'models',
      'search',
      'accounts',
      'permissions',
    ])
    next('Try it')
    await waitFor(() => {
      expect(onTryIt).toHaveBeenCalledWith(expect.stringContaining('retrieval-augmented'))
    })
    expect((await client.setup.status()).firstRunNeeded).toBe(false)
  })

  it('finishes without trying', async () => {
    const { onExit, onTryIt } = await draw('fresh', {})
    for (let i = 0; i < 5; i += 1) {
      next('Skip')
      await screen.findByRole('list', { name: 'Progress' })
    }
    await screen.findByRole('heading', { level: 2, name: 'Try it' })
    next('Finish without trying')
    await waitFor(() => {
      expect(onExit).toHaveBeenCalled()
    })
    expect(onTryIt).not.toHaveBeenCalled()
  })

  it('shows install help and no models list when no runtime answers', async () => {
    await draw('no-runtime')
    expect(await screen.findByText(/No model runtime answered/)).toBeTruthy()
    expect(screen.getByRole('link', { name: /ollama.com/ }).getAttribute('href')).toBe(
      'https://ollama.com/download',
    )
    expect(screen.queryByText('Installed models')).toBeNull()
  })

  it('suggests an example starter set, with copyable commands and no download', async () => {
    await draw('no-models')
    expect(await screen.findByText(/Example starter set for 16 GB/)).toBeTruthy()
    expect(screen.getByText('ollama pull llama3.2:3b')).toBeTruthy()
    expect(screen.getByText(/never downloads a model on its own/)).toBeTruthy()
    const write = vi.fn(() => Promise.resolve())
    Object.defineProperty(globalThis.navigator, 'clipboard', {
      value: { writeText: write },
      configurable: true,
    })
    const [copy] = screen.getAllByRole('button', { name: 'Copy command' })
    if (copy === undefined) throw new Error('no copy button')
    fireEvent.click(copy)
    expect(write).toHaveBeenCalledWith('ollama pull llama3.2:3b')
  })

  it('asks before loading a model that is not loaded, then probes it', async () => {
    const { client } = await draw()
    await screen.findByText('gemma3:12b')
    const row = screen.getByText('gemma3:12b').closest('li') as HTMLElement
    fireEvent.click(within(row).getByRole('button', { name: 'Probe' }))
    const ask = await screen.findByRole('group', { name: 'Load a model to probe it?' })
    expect(ask.textContent).toContain('is not loaded')
    fireEvent.click(screen.getByRole('button', { name: 'Load it and probe' }))
    await waitFor(() => {
      expect(screen.queryByRole('group', { name: 'Load a model to probe it?' })).toBeNull()
    })
    expect(
      (await client.setup.models()).models.filter((m) => m.probe === 'probed'),
    ).not.toHaveLength(0)
  })

  it('creates a brain from the default folder', async () => {
    const { client } = await draw()
    next()
    await screen.findByRole('heading', { level: 2, name: 'Brain' })
    const input = await screen.findByDisplayValue('~/Documents/Brain')
    fireEvent.input(input, { target: { value: '~/Notes/My Brain' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create brain' }))
    expect(await screen.findByText(/Brain ready at/)).toBeTruthy()
    expect((await client.setup.brain()).brain?.path).toBe('~/Notes/My Brain')
  })

  async function adoptWith(tick: boolean) {
    const { client } = await draw()
    const apply = vi.spyOn(client.setup, 'applyBrain')
    next()
    await screen.findByRole('heading', { level: 2, name: 'Brain' })
    fireEvent.click(await screen.findByLabelText(/folder of notes/i))
    if (tick) fireEvent.click(screen.getByRole('checkbox', { name: /no notes/i }))
    fireEvent.click(screen.getByRole('button', { name: 'Use this folder' }))
    await waitFor(() => {
      expect(apply).toHaveBeenCalledTimes(1)
    })
    return apply.mock.calls[0]?.[0]
  }

  it('does not say yes to an empty folder unless the box is ticked', async () => {
    expect(await adoptWith(false)).not.toHaveProperty('confirmEmpty')
  })

  it('sends the yes for an empty folder when the box is ticked', async () => {
    expect(await adoptWith(true)).toMatchObject({ action: 'adopt', confirmEmpty: true })
  })

  it('offers to look in Documents only on request, and explains why first', async () => {
    await draw()
    next()
    expect(await screen.findByText(/it only looks when you press the button/)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Look in Documents' })).toBeTruthy()
  })

  it('saves the search choice and says keys are coming soon', async () => {
    const { client } = await draw()
    next()
    await screen.findByRole('heading', { level: 2, name: 'Brain' })
    next('Skip')
    await screen.findByRole('heading', { level: 2, name: 'Search' })
    expect(await screen.findByText(/Coming soon/)).toBeTruthy()
    fireEvent.click(screen.getByLabelText(/keyless DuckDuckGo fallback/))
    fireEvent.input(screen.getByPlaceholderText('http://127.0.0.1:8888'), {
      target: { value: 'http://127.0.0.1:8888' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Save these choices' }))
    expect(await screen.findByRole('button', { name: 'Saved' })).toBeTruthy()
    expect((await client.setup.search()).current).toEqual({
      searxngUrl: 'http://127.0.0.1:8888',
      ddgs: false,
    })
  })

  it('keeps accounts off and turns X on with its switch', async () => {
    const { client } = await draw()
    next()
    await screen.findByRole('heading', { level: 2, name: 'Brain' })
    next('Skip')
    await screen.findByRole('heading', { level: 2, name: 'Search' })
    next('Skip')
    expect(await screen.findByRole('heading', { level: 2, name: 'Accounts' })).toBeTruthy()
    expect(screen.getAllByText('Later')).toHaveLength(2)
    const toggle = await screen.findByRole('switch', { name: 'Include X in social search' })
    expect((toggle as HTMLInputElement).checked).toBe(false)
    fireEvent.click(toggle)
    await waitFor(async () => {
      expect((await client.setup.accounts()).x.enabled).toBe(true)
    })
  })

  it('explains permissions, lists blocked apps, and cannot check while computer use is off', async () => {
    await draw()
    for (let i = 0; i < 4; i += 1) {
      next('Skip')
      await screen.findByRole('list', { name: 'Progress' })
    }
    expect(await screen.findByRole('heading', { level: 2, name: 'Permissions' })).toBeTruthy()
    expect(await screen.findByText('Accessibility')).toBeTruthy()
    expect(screen.getByText('Screen Recording')).toBeTruthy()
    expect(screen.getByText(/Apps SIRUS never touches/)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Check status' }).hasAttribute('disabled')).toBe(true)
    expect(screen.getByText(/Computer use is off/)).toBeTruthy()
  })

  it('shows a core error with a way to retry', async () => {
    const client = createMockCore({ speed: Infinity, setup: 'fresh' })
    const failing: AppClient = {
      ...client,
      setup: { ...client.setup, models: () => Promise.reject(new Error('The core went away.')) },
    }
    const status = await client.setup.status()
    render(
      h(SetupFlow, { client: failing, status, rerun: false, onExit: vi.fn(), onTryIt: vi.fn() }),
    )
    expect(await screen.findByText('The core went away.')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy()
  })

  it('re-run starts at the top and can be closed', async () => {
    const client = createMockCore({ speed: Infinity, setup: 'done' })
    const status = await client.setup.status()
    const onExit = vi.fn()
    render(h(SetupFlow, { client, status, rerun: true, onExit, onTryIt: vi.fn() }))
    expect(await screen.findByRole('heading', { level: 2, name: 'Models' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(onExit).toHaveBeenCalled()
  })
})
