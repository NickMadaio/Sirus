// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact'
import { h } from 'preact'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createMockCore } from '../mock/mock-core.js'
import type { MockSetupMode } from '../mock/mock-setup.js'
import { createStore } from '../state/store.js'
import { HomeApp } from './HomeApp.js'

beforeEach(() => {
  Element.prototype.scrollTo = () => undefined
})
afterEach(cleanup)

function draw(setup: MockSetupMode) {
  const client = createMockCore({ speed: Infinity, setup })
  const store = createStore(client)
  render(h(HomeApp, { store, initialSession: null }))
  return { store, client }
}

async function skipToEnd(): Promise<void> {
  for (let i = 0; i < 5; i += 1) {
    fireEvent.click(await screen.findByRole('button', { name: 'Skip' }))
    await screen.findByRole('list', { name: 'Progress' })
  }
}

describe('first run in the home window', () => {
  it('shows setup, not the chat list, until setup is finished', async () => {
    draw('fresh')
    expect(await screen.findByRole('heading', { level: 2, name: 'Models' })).toBeTruthy()
    expect(screen.queryByText('Compare local embedding models')).toBeNull()
  })

  it('goes straight to the home view when setup is already done', async () => {
    draw('done')
    expect(await screen.findByText('Compare local embedding models')).toBeTruthy()
    expect(screen.queryByRole('heading', { name: 'Models' })).toBeNull()
  })

  it('"Finish without trying" lands on the home view', async () => {
    const { store } = draw('fresh')
    await screen.findByRole('heading', { level: 2, name: 'Models' })
    await skipToEnd()
    fireEvent.click(await screen.findByRole('button', { name: 'Finish without trying' }))
    expect(await screen.findByText('Compare local embedding models')).toBeTruthy()
    expect(store.setup.value?.firstRunNeeded).toBe(false)
  })

  it('"Try it" starts a normal research turn in a new chat', async () => {
    const { store } = draw('fresh')
    await screen.findByRole('heading', { level: 2, name: 'Models' })
    await skipToEnd()
    fireEvent.click(await screen.findByRole('button', { name: 'Try it' }))
    await waitFor(() => {
      expect(screen.getByLabelText('Stop')).toBeTruthy()
    })
    const mine = store.sessions.value.find((s) => s.state !== 'idle')
    expect(mine?.title).toMatch(/short paragraphs/)
    expect(store.selectedId.value).toBe(mine?.id)
  })

  it('Settings has "Run setup again", which reopens the flow and can be closed', async () => {
    draw('done')
    fireEvent.click(await screen.findByLabelText('Settings'))
    fireEvent.click(await screen.findByRole('button', { name: 'Setup' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Run setup again' }))
    expect(await screen.findByRole('heading', { level: 2, name: 'Models' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(await screen.findByText('Compare local embedding models')).toBeTruthy()
  })
})
