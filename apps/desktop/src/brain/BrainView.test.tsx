// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact'
import { h } from 'preact'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createMockBrain } from '../mock/mock-brain.js'
import { BrainView } from './BrainView.js'

afterEach(() => {
  cleanup()
  delete window.__SIRUS__
})

const draw = (onLocate = vi.fn()) => {
  render(h(BrainView, { client: createMockBrain(), onLocate }))
  return onLocate
}

describe('BrainView', () => {
  it('shows the path, the note count and the list of notes', async () => {
    draw()
    expect(await screen.findByText('4 notes', { exact: false })).toBeTruthy()
    expect(screen.getByText('Embedding models', { selector: '.note-row-title' })).toBeTruthy()
    expect(screen.getByText('Pick a note to read it.')).toBeTruthy()
  })

  it('opens a note, renders its Markdown and follows a [[link]] to another note', async () => {
    draw()
    fireEvent.click(await screen.findByText('Embedding models', { selector: '.note-row-title' }))
    expect(await screen.findByRole('heading', { name: 'Embedding models', level: 2 })).toBeTruthy()
    expect(screen.getByText('nomic-embed-text: small and quick')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Facts', hidden: false }))
    expect(await screen.findByRole('heading', { name: 'Facts', level: 2 })).toBeTruthy()
  })

  it('lists backlinks and opens one', async () => {
    draw()
    fireEvent.click(await screen.findByText('Retrieval basics', { selector: '.note-row-title' }))
    const section = await screen.findByLabelText('Backlinks')
    const link = await waitFor(() => {
      const button = section.querySelector('button')
      if (button === null) throw new Error('no backlink yet')
      return button
    })
    fireEvent.click(link)
    await waitFor(() => {
      expect(screen.getAllByRole('heading', { level: 2 }).length).toBeGreaterThan(0)
    })
  })

  it('searches, and says so when nothing matches', async () => {
    draw()
    await screen.findByText('Embedding models', { selector: '.note-row-title' })
    const box = screen.getByLabelText('Search notes')
    fireEvent.input(box, { target: { value: 'zzzz-nothing' } })
    expect(await screen.findByText('Nothing matches that search.')).toBeTruthy()
    fireEvent.input(box, { target: { value: 'retrieval' } })
    await waitFor(() => {
      expect(screen.queryByText('Nothing matches that search.')).toBeNull()
    })
    expect(screen.getAllByText('Retrieval basics', { selector: '.note-row-title' })).toHaveLength(1)
  })

  it('offers Locate… and calls the shell to open the folder only when it has that hook', async () => {
    const onLocate = draw()
    await screen.findByText('4 notes', { exact: false })
    expect(screen.queryByText('Open brain folder')).toBeNull()
    fireEvent.click(screen.getByText('Locate…'))
    expect(onLocate).toHaveBeenCalled()
    cleanup()
    const openBrainFolder = vi.fn(() => Promise.resolve())
    window.__SIRUS__ = { openBrainFolder }
    draw()
    fireEvent.click(await screen.findByText('Open brain folder'))
    expect(openBrainFolder).toHaveBeenCalled()
  })

  it('explains when there is no brain, and leads to setup', async () => {
    const client = {
      ...createMockBrain(),
      info: () => Promise.resolve({ available: false as const, reason: 'No brain is set up yet.' }),
    }
    const onLocate = vi.fn()
    render(h(BrainView, { client, onLocate }))
    expect(await screen.findByText('No brain is set up yet.')).toBeTruthy()
    fireEvent.click(screen.getByText('Locate or create a brain'))
    expect(onLocate).toHaveBeenCalled()
  })

  it('shows a failure to read as an alert, not a crash', async () => {
    const client = { ...createMockBrain(), info: () => Promise.reject(new Error('core is down')) }
    render(h(BrainView, { client, onLocate: vi.fn() }))
    expect(await screen.findByText('core is down')).toBeTruthy()
  })
})
