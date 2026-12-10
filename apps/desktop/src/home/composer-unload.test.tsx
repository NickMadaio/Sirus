// @vitest-environment happy-dom
import type { ModelSummary } from '@sirus/app-api'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/preact'
import { h } from 'preact'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Composer } from './Composer.js'

afterEach(cleanup)

const GIB = 1024 ** 3
const caps = { tools: true, vision: false, thinking: false, embedding: false }
const models: readonly ModelSummary[] = [
  { name: 'mine:4b', sizeBytes: 3 * GIB, capabilities: caps, loaded: true, ownedBySirus: true },
  { name: 'theirs:9b', sizeBytes: 6 * GIB, capabilities: caps, loaded: true, ownedBySirus: false },
]

const draw = (onUnloadModel?: (name: string, confirmed?: boolean) => Promise<string | null>) =>
  render(
    h(Composer, {
      running: false,
      models,
      defaultModel: 'mine:4b',
      defaultOrchestrator: false,
      onSend: vi.fn().mockResolvedValue(true),
      onStop: vi.fn(),
      ...(onUnloadModel === undefined ? {} : { onUnloadModel }),
    }),
  )

describe('unloading from the composer', () => {
  it('unloads the current model from the chip, and shows why when it did not work', async () => {
    const onUnloadModel = vi.fn().mockResolvedValue('Still in use by a running turn.')
    draw(onUnloadModel)
    fireEvent.click(screen.getByRole('button', { name: 'Unload mine:4b' }))
    expect(onUnloadModel).toHaveBeenCalledWith('mine:4b', false)
    expect((await screen.findByRole('alert')).textContent).toContain('Still in use')
  })

  it('unloads another app’s model only after the user confirms, and nothing without a core', async () => {
    const onUnloadModel = vi.fn().mockResolvedValue(null)
    draw(onUnloadModel)
    fireEvent.click(screen.getByRole('button', { name: /Model:/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Unload theirs:9b in the list' }))
    expect(onUnloadModel).not.toHaveBeenCalled()
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Unload' }))
    await waitFor(() => {
      expect(onUnloadModel).toHaveBeenCalledWith('theirs:9b', true)
    })
    cleanup()
    draw()
    expect(screen.queryByRole('button', { name: /^Unload/ })).toBeNull()
  })

  it('clears the busy state when the unload ends', async () => {
    const onUnloadModel = vi.fn().mockResolvedValue(null)
    draw(onUnloadModel)
    fireEvent.click(screen.getByRole('button', { name: 'Unload mine:4b' }))
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Unload mine:4b' }).textContent).toBe('Unload')
    })
  })

  it('asks the question when the core says another app loaded the model after all', async () => {
    const onUnloadModel = vi
      .fn()
      .mockResolvedValueOnce({ needsConfirm: true, message: 'Another app loaded mine:4b.' })
    draw(onUnloadModel)
    fireEvent.click(screen.getByRole('button', { name: 'Unload mine:4b' }))
    expect((await screen.findByRole('alertdialog')).textContent).toContain('Unload mine:4b?')
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('starts one unload at a time', () => {
    const onUnloadModel = vi.fn(() => new Promise<null>(() => undefined))
    draw(onUnloadModel)
    const chip = screen.getByRole('button', { name: 'Unload mine:4b' })
    fireEvent.click(chip)
    fireEvent.click(chip)
    expect(onUnloadModel).toHaveBeenCalledTimes(1)
  })
})
