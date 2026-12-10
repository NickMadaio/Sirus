// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact'
import { h } from 'preact'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { SetupBrainFind, SetupClient } from '@sirus/app-api'
import { BrainFinder } from './BrainFinder.js'

afterEach(() => {
  cleanup()
  delete window.__SIRUS__
})

const INFO = {
  path: '/n/Orion',
  id: 'i1',
  mode: 'created' as const,
  readOnly: false,
  name: "Orion's brain",
}

const base: SetupBrainFind = {
  status: 'none',
  reason: 'none',
  candidates: [],
  defaultPath: '/Users/me/Documents/Brain',
  scanned: true,
}

function stub(find: SetupBrainFind) {
  const applyBrain = vi.fn((body: { path: string }) =>
    Promise.resolve({
      brain: { ...INFO, path: body.path },
      locator: 'written' as const,
      notes: [],
    }),
  )
  const brain = vi.fn(() => Promise.resolve(find))
  const setup = { brain, applyBrain } as unknown as SetupClient
  return { setup, applyBrain, brain }
}

const vault = {
  path: '/Users/me/Documents/Vault',
  kind: 'folder' as const,
  name: 'Vault',
  noteCount: 12,
  lastModifiedMs: 1,
}
const marked = {
  path: '/Users/me/Documents/Orion',
  id: 'i1',
  kind: 'brain' as const,
  name: "Orion's brain",
  noteCount: 40,
  lastModifiedMs: 2,
}

describe('BrainFinder', () => {
  it('searches first, then says when nothing was found, and warns about Documents access', async () => {
    const { setup } = stub(base)
    render(h(BrainFinder, { setup }))
    expect(screen.getByText('Searching…')).toBeTruthy()
    expect(await screen.findByText('No brain found')).toBeTruthy()
    expect(
      screen.getByText('macOS may ask SIRUS for access to your Documents folder.'),
    ).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Choose folder…' })).toBeNull()
  })

  it('saves a brain it found by scanning, and names it', async () => {
    const { setup, applyBrain } = stub({
      ...base,
      status: 'found',
      source: 'scan',
      brain: INFO,
    })
    render(h(BrainFinder, { setup }))
    expect(await screen.findByText("Using Orion's brain")).toBeTruthy()
    await waitFor(() => {
      expect(applyBrain).toHaveBeenCalledWith({ action: 'locate', path: '/n/Orion' })
    })
  })

  it('does not save again a brain that settings already name', async () => {
    const { setup, applyBrain } = stub({
      ...base,
      status: 'found',
      source: 'settings',
      brain: INFO,
    })
    render(h(BrainFinder, { setup }))
    expect(await screen.findByText("Using Orion's brain")).toBeTruthy()
    expect(applyBrain).not.toHaveBeenCalled()
  })

  it('lists candidates: a marked brain is located, a vault is adopted', async () => {
    const { setup, applyBrain } = stub({ ...base, status: 'choose', candidates: [marked, vault] })
    render(h(BrainFinder, { setup }))
    expect(await screen.findByText('Found 2 possible brains')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: `Use Vault at ${vault.path}` }))
    await waitFor(() => {
      expect(applyBrain).toHaveBeenCalledWith({ action: 'adopt', path: vault.path })
    })
    expect(await screen.findByText("Using Orion's brain")).toBeTruthy()
  })

  it('locates a marked candidate', async () => {
    const { setup, applyBrain } = stub({ ...base, status: 'choose', candidates: [marked] })
    render(h(BrainFinder, { setup }))
    fireEvent.click(await screen.findByRole('button', { name: /Use Orion's brain at/ }))
    await waitFor(() => {
      expect(applyBrain).toHaveBeenCalledWith({ action: 'locate', path: marked.path })
    })
  })

  it('adopts the folder the picker returns, and ignores a cancel', async () => {
    const answers = [null, '/Users/me/Notes']
    window.__SIRUS__ = { pickFolder: () => Promise.resolve(answers.shift() ?? null) }
    const { setup, applyBrain } = stub(base)
    render(h(BrainFinder, { setup }))
    const button = await screen.findByRole('button', { name: 'Choose folder…' })
    fireEvent.click(button)
    await Promise.resolve()
    expect(applyBrain).not.toHaveBeenCalled()
    fireEvent.click(button)
    await waitFor(() => {
      expect(applyBrain).toHaveBeenCalledWith({ action: 'adopt', path: '/Users/me/Notes' })
    })
  })

  it('asks before using a chosen folder that has no notes', async () => {
    window.__SIRUS__ = { pickFolder: () => Promise.resolve('/Users/me/Empty') }
    const { setup, applyBrain } = stub(base)
    applyBrain.mockRejectedValueOnce(new Error('That folder has no notes (.md files) in it.'))
    render(h(BrainFinder, { setup }))
    fireEvent.click(await screen.findByRole('button', { name: 'Choose folder…' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Use it anyway' }))
    await waitFor(() => {
      expect(applyBrain).toHaveBeenLastCalledWith({
        action: 'adopt',
        path: '/Users/me/Empty',
        confirmEmpty: true,
      })
    })
  })

  it('creates a new brain at the default folder', async () => {
    const { setup, applyBrain } = stub(base)
    render(h(BrainFinder, { setup }))
    fireEvent.click(await screen.findByRole('button', { name: 'Create a new brain' }))
    await waitFor(() => {
      expect(applyBrain).toHaveBeenCalledWith({
        action: 'create',
        path: '/Users/me/Documents/Brain',
      })
    })
  })

  it('says an unavailable brain is unavailable and offers Retry', async () => {
    const { setup, brain } = stub({
      ...base,
      status: 'unavailable',
      unavailablePath: '/Volumes/x/Brain',
    })
    render(h(BrainFinder, { setup }))
    expect(await screen.findByText('The saved brain is not available')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await waitFor(() => {
      expect(brain).toHaveBeenCalledTimes(2)
    })
  })

  it('says it is using the current brain, ticks it, and still lists the others', async () => {
    const current = { path: marked.path, name: "Orion's brain" }
    const { setup } = stub({ ...base, status: 'choose', candidates: [marked, vault] })
    render(h(BrainFinder, { setup, current }))
    expect(await screen.findByText("Using Orion's brain")).toBeTruthy()
    expect(screen.queryByText('No brain found')).toBeNull()
    const ticked = screen.getByRole('button', { name: `In use: Orion's brain at ${marked.path}` })
    expect(ticked.getAttribute('aria-pressed')).toBe('true')
    expect(ticked.hasAttribute('disabled')).toBe(true)
    expect(screen.getByRole('button', { name: `Use Vault at ${vault.path}` })).toBeTruthy()
  })

  it('lists a brain another app made next to the one in use, and connects it on a click', async () => {
    const other = { ...marked, path: '/Users/me/Desktop/Shared', name: "Shared's brain" }
    const { setup, applyBrain } = stub({
      ...base,
      status: 'found',
      source: 'settings',
      brain: INFO,
      candidates: [{ ...marked, path: INFO.path, name: INFO.name }, other],
    })
    render(h(BrainFinder, { setup }))
    expect(await screen.findByText("Using Orion's brain")).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: `Use Shared's brain at ${other.path}` }))
    await waitFor(() => {
      expect(applyBrain).toHaveBeenCalledWith({ action: 'locate', path: other.path })
    })
  })

  it('ticks the brain in use even when the search did not list it', async () => {
    const { setup } = stub({ ...base, status: 'found', source: 'settings', brain: INFO })
    render(h(BrainFinder, { setup }))
    expect(
      await screen.findByRole('button', { name: `In use: Orion's brain at ${INFO.path}` }),
    ).toBeTruthy()
  })

  it('falls back to the path when the current brain has no name', async () => {
    const { setup } = stub(base)
    render(h(BrainFinder, { setup, current: { path: '/Users/me/Documents/Brain' } }))
    expect(await screen.findByText('Using /Users/me/Documents/Brain')).toBeTruthy()
  })

  it('offers Done, which closes the panel', async () => {
    const onClose = vi.fn()
    const { setup } = stub(base)
    render(h(BrainFinder, { setup, onClose }))
    fireEvent.click(await screen.findByRole('button', { name: 'Done' }))
    expect(onClose).toHaveBeenCalled()
  })

  it('tells the owner the search itself failed', async () => {
    const setup = { brain: () => Promise.reject(new Error('core down')) } as unknown as SetupClient
    render(h(BrainFinder, { setup }))
    expect(await screen.findByText('core down')).toBeTruthy()
  })
})
