// @vitest-environment happy-dom
/* eslint-disable @typescript-eslint/no-unnecessary-type-assertion -- tests poke at partial doubles */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact'
import { h } from 'preact'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createMockCore } from '../mock/mock-core.js'
import { createStore } from '../state/store.js'
import { ChatBar } from './ChatBar.js'

afterEach(() => {
  cleanup()
  delete window.__SIRUS__
})

const draw = (initialSession?: string) => {
  const store = createStore(createMockCore({ speed: Infinity }))
  render(h(ChatBar, { store, initialSession: initialSession ?? null }))
  return store
}

describe('ChatBar', () => {
  it('starts focused and empty', () => {
    draw()
    const input = screen.getByLabelText('Ask SIRUS')
    expect(document.activeElement).toBe(input)
    expect((screen.getByLabelText('Send') as HTMLButtonElement).disabled).toBe(true)
  })

  it('wraps long text in a textarea that starts as one row', () => {
    draw()
    const input = screen.getByLabelText('Ask SIRUS') as HTMLTextAreaElement
    expect(input.tagName).toBe('TEXTAREA')
    expect(input.getAttribute('rows')).toBe('1')
  })

  it('Shift+Enter adds a line instead of sending', async () => {
    const store = draw()
    const input = screen.getByLabelText('Ask SIRUS')
    fireEvent.input(input, { target: { value: 'research x' } })
    fireEvent.keyDown(input, { key: 'Enter', shiftKey: true })
    await new Promise((r) => setTimeout(r, 50))
    expect(store.sessions.value.some((s) => s.state === 'working')).toBe(false)
    expect((input as HTMLTextAreaElement).value).toBe('research x')
  })

  it('Enter during IME composition does not send', async () => {
    const store = draw()
    const input = screen.getByLabelText('Ask SIRUS')
    fireEvent.input(input, { target: { value: 'research x' } })
    fireEvent.keyDown(input, { key: 'Enter', isComposing: true })
    await new Promise((r) => setTimeout(r, 50))
    expect(store.sessions.value.some((s) => s.state === 'working')).toBe(false)
    expect((input as HTMLTextAreaElement).value).toBe('research x')
  })

  it('Escape asks the shell to hide the bar, and is harmless without a shell', async () => {
    draw()
    fireEvent.keyDown(window, { key: 'Escape' })
    const hide = vi.fn()
    window.__SIRUS__ = { hide }
    fireEvent.keyDown(window, { key: 'Escape' })
    fireEvent.keyDown(window, { key: 'a' })
    // The bar plays its short exit before the shell hides it.
    await waitFor(() => {
      expect(hide).toHaveBeenCalledOnce()
    })
  })

  it('sends on Enter, shows the plan and the inline approval, then the result with Open in app', async () => {
    const store = draw()
    const input = screen.getByLabelText('Ask SIRUS')
    fireEvent.input(input, { target: { value: 'research things' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(await screen.findByText('Needs your OK', {}, { timeout: 3000 })).toBeTruthy()
    expect(screen.getByText(/Step 4 of 5/)).toBeTruthy()
    expect(screen.getByLabelText('Stop')).toBeTruthy()
    fireEvent.click(screen.getByText('Approve all'))
    expect(await screen.findByText('Short answer', {}, { timeout: 3000 })).toBeTruthy()
    const link = screen.getByText('Open in app') as HTMLAnchorElement
    expect(link.getAttribute('href')).toBe(`index.html?session=${store.selectedId.value ?? ''}`)
  })

  it('Open in app calls the shell when it provides one', async () => {
    draw()
    const input = screen.getByLabelText('Ask SIRUS')
    fireEvent.input(input, { target: { value: 'fix the test' } })
    fireEvent.click(screen.getByLabelText('Send'))
    const link = await screen.findByText('Open in app', {}, { timeout: 3000 })
    const openHome = vi.fn()
    window.__SIRUS__ = { openHome }
    fireEvent.click(link)
    expect(openHome).toHaveBeenCalledOnce()
  })

  it('ignores blank input and sends while running', async () => {
    const store = draw()
    const input = screen.getByLabelText('Ask SIRUS')
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(store.sessions.value.some((s) => s.state === 'working')).toBe(false)
    fireEvent.input(input, { target: { value: 'research x' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    await screen.findByText('Needs your OK', {}, { timeout: 3000 })
    fireEvent.input(input, { target: { value: 'another' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect((input as HTMLTextAreaElement).value).toBe('another')
  })

  it('stops a running turn', async () => {
    const store = draw()
    fireEvent.input(screen.getByLabelText('Ask SIRUS'), { target: { value: 'research x' } })
    fireEvent.click(screen.getByLabelText('Send'))
    await screen.findByText('Needs your OK', {}, { timeout: 3000 })
    fireEvent.click(screen.getByLabelText('Stop'))
    await waitFor(
      () => {
        expect(store.threads.value.get(store.selectedId.value ?? '')?.[0]?.state).toBe('cancelled')
      },
      { timeout: 3000 },
    )
  })

  it('opens an existing session when given one', async () => {
    draw('s_seed_2')
    expect(await screen.findByText(/Fixed the flaky retry test/)).toBeTruthy()
  })

  it('shows core errors', async () => {
    const store = draw()
    store.error.value = 'No connection'
    expect(await screen.findByText('No connection')).toBeTruthy()
  })

  it('puts the text back when the chat cannot be created', async () => {
    const core = createMockCore({ speed: Infinity })
    const store = createStore({
      ...core,
      createSession: () => Promise.reject(new Error('no core')),
    })
    render(h(ChatBar, { store, initialSession: null }))
    const input = screen.getByLabelText('Ask SIRUS') as HTMLTextAreaElement
    fireEvent.input(input, { target: { value: 'do not lose me' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    await waitFor(() => {
      expect(input.value).toBe('do not lose me')
    })
  })

  it('creates one chat for two quick Enters', async () => {
    const core = createMockCore({ speed: Infinity })
    const createSession = vi.fn((...args: Parameters<typeof core.createSession>) =>
      core.createSession(...args),
    )
    const store = createStore({ ...core, createSession })
    render(h(ChatBar, { store, initialSession: null }))
    const input = screen.getByLabelText('Ask SIRUS') as HTMLTextAreaElement
    fireEvent.input(input, { target: { value: 'hello' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    fireEvent.input(input, { target: { value: 'hello' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    await waitFor(() => {
      expect(store.selectedId.value).not.toBeNull()
    })
    expect(createSession).toHaveBeenCalledTimes(1)
  })
  it('has a + menu that sets a removable mode chip and tints the bar', () => {
    draw()
    expect(screen.queryByRole('group', { name: /Mode:/ })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Mode and options' }))
    fireEvent.click(screen.getByRole('menuitemradio', { name: /Code/ }))
    expect(screen.getByRole('group', { name: 'Mode: Code' })).toBeTruthy()
    expect(document.querySelector('.bar-stack')?.getAttribute('data-skill')).toBe('code')
    fireEvent.click(screen.getByRole('button', { name: 'Back to Auto' }))
    expect(screen.queryByRole('group', { name: /Mode:/ })).toBeNull()
    expect(document.querySelector('.bar-stack')?.getAttribute('data-skill')).toBe('auto')
  })

  it('sends with the chosen mode', async () => {
    const store = draw()
    const send = vi.spyOn(store, 'send')
    fireEvent.click(screen.getByRole('button', { name: 'Mode and options' }))
    fireEvent.click(screen.getByRole('menuitemradio', { name: /Research/ }))
    const input = screen.getByLabelText('Ask SIRUS')
    fireEvent.input(input, { target: { value: 'find it' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    await waitFor(() => {
      expect(send).toHaveBeenCalledWith(expect.any(String), { text: 'find it', skill: 'research' })
    })
  })

  it('shows the star mark steady when idle and twinkling while working', async () => {
    draw()
    const star = document.querySelector('.bar-star')
    expect(star?.getAttribute('aria-hidden')).toBe('true')
    expect(document.querySelector('.bar-stack')?.hasAttribute('data-working')).toBe(false)
    fireEvent.input(screen.getByLabelText('Ask SIRUS'), { target: { value: 'research x' } })
    fireEvent.click(screen.getByLabelText('Send'))
    await screen.findByText('Needs your OK', {}, { timeout: 3000 })
    expect(document.querySelector('.bar-stack')?.hasAttribute('data-working')).toBe(true)
  })

  it('puts the answer above the field, not inside the card', async () => {
    draw()
    fireEvent.input(screen.getByLabelText('Ask SIRUS'), { target: { value: 'fix the test' } })
    fireEvent.click(screen.getByLabelText('Send'))
    await screen.findByText('Open in app', {}, { timeout: 3000 })
    const stack = document.querySelector('.bar-stack')
    expect(stack?.firstElementChild?.classList.contains('bar-answer')).toBe(true)
    expect(document.querySelector('.cbar .bar-answer')).toBeNull()
  })
})

describe('ChatBar orchestrator switch', () => {
  const openMenu = (): void => {
    fireEvent.click(screen.getByRole('button', { name: 'Mode and options' }))
  }

  it('shows the saved or auto state, not always off, and says when it is not installed', async () => {
    draw()
    openMenu()
    const row = await screen.findByRole('menuitemcheckbox', { name: /Orchestrator mode/ })
    await waitFor(() => {
      expect(row.textContent).toContain('Not installed — get it in Settings')
    })
    expect(row.getAttribute('aria-checked')).toBe('false')
  })

  it('saves a toggle as the setting, with only that key', async () => {
    const core = createMockCore({ speed: Infinity })
    await core.pullModel('tev1:0.8b')
    await waitFor(
      async () => {
        expect((await core.orchestrator()).installed).toBe(true)
      },
      { timeout: 4000 },
    )
    const patch = vi.spyOn(core, 'patchSettings')
    const store = createStore(core)
    render(h(ChatBar, { store, initialSession: null }))
    openMenu()
    const row = await screen.findByRole('menuitemcheckbox', { name: /Orchestrator mode/ })
    await waitFor(() => {
      expect(row.getAttribute('aria-checked')).toBe('true')
    })
    fireEvent.click(row)
    expect(patch).toHaveBeenCalledWith({ orchestrator: false })
  })
})
