// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact'
import { h } from 'preact'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createMockBrain } from '../mock/mock-brain.js'
import { createMockCore } from '../mock/mock-core.js'
import { BrainView } from './BrainView.js'

afterEach(() => {
  cleanup()
  delete window.__SIRUS__
})

const setup = createMockCore({ speed: Infinity, setup: 'done' }).setup

const draw = () => {
  render(h(BrainView, { client: createMockBrain(), setup }))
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

  it('offers Change brain, and the shell folder hook only when it has one', async () => {
    draw()
    await screen.findByText('4 notes', { exact: false })
    expect(screen.queryByText('Open brain folder')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Create a new brain' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Change brain' }))
    expect(await screen.findByRole('button', { name: 'Create a new brain' })).toBeTruthy()
    cleanup()
    const openBrainFolder = vi.fn(() => Promise.resolve())
    window.__SIRUS__ = { openBrainFolder }
    draw()
    fireEvent.click(await screen.findByText('Open brain folder'))
    expect(openBrainFolder).toHaveBeenCalled()
  })

  it('shows the finder as a panel that names the current brain and hides the notes', async () => {
    draw()
    await screen.findByText('4 notes', { exact: false })
    fireEvent.click(screen.getByRole('button', { name: 'Change brain' }))
    expect(await screen.findByText(/^Using /)).toBeTruthy()
    expect(screen.queryByText('No brain found')).toBeNull()
    expect(screen.queryByLabelText('Search notes')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Done' }))
    expect(await screen.findByLabelText('Search notes')).toBeTruthy()
  })

  it('searches for a brain itself when there is none', async () => {
    const client = {
      ...createMockBrain(),
      info: () => Promise.resolve({ available: false as const, reason: 'No brain is set up yet.' }),
    }
    render(h(BrainView, { client, setup }))
    expect(await screen.findByText('No brain is set up yet.')).toBeTruthy()
    expect(await screen.findByText('Found 2 possible brains')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Create a new brain' })).toBeTruthy()
  })

  it('shows a failure to read as an alert, not a crash', async () => {
    const client = { ...createMockBrain(), info: () => Promise.reject(new Error('core is down')) }
    render(h(BrainView, { client, setup }))
    expect(await screen.findByText('core is down')).toBeTruthy()
  })
})
