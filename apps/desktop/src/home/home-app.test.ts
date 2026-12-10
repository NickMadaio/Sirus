// @vitest-environment happy-dom
/* eslint-disable @typescript-eslint/no-non-null-assertion -- tests poke at partial doubles */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/preact'
import { h } from 'preact'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createMockCore } from '../mock/mock-core.js'
import { createStore } from '../state/store.js'
import { HomeApp } from './HomeApp.js'

beforeEach(() => {
  // happy-dom has no layout, so give the thread a scroll box to write to.
  Element.prototype.scrollTo = () => undefined
})
afterEach(cleanup)

const draw = (initialSession?: string, core = createMockCore({ speed: Infinity })) => {
  const store = createStore(core)
  render(h(HomeApp, { store, initialSession: initialSession ?? null }))
  return store
}

/** A mock core whose decision model is installed, so the orchestrator switch can be used. */
async function coreWithDecisionModel() {
  const core = createMockCore({ speed: Infinity })
  await core.pullModel('tev1:0.8b')
  await waitFor(
    async () => {
      expect((await core.orchestrator()).installed).toBe(true)
    },
    { timeout: 4000 },
  )
  return core
}

describe('HomeApp', () => {
  it('lists the seeded projects and chats', async () => {
    draw()
    expect(await screen.findByText('Compare local embedding models')).toBeTruthy()
    expect(screen.getByText('Fix the flaky retry test', { selector: '.row-title' })).toBeTruthy()
    expect(screen.getByRole('group', { name: 'Project constellation' })).toBeTruthy()
  })

  it('opens a finished chat and shows plan, tool cards, answer, sources and stats', async () => {
    draw('s_seed_1')
    expect(await screen.findByText('Short answer')).toBeTruthy()
    expect(screen.queryByText('All 5 steps')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /^Worked for / }))
    expect(screen.getByText('All 5 steps')).toBeTruthy()
    expect(screen.getAllByText('web_read').length).toBe(3)
    expect(screen.getByText('A benchmark of open embedding models')).toBeTruthy()
    expect(screen.getByText(/5 steps · 5 tool calls/)).toBeTruthy()
    fireEvent.click(screen.getByText('All 5 steps'))
    expect(screen.getByText('Cross-check the figures')).toBeTruthy()
  })

  it('opens a chat from the sidebar', async () => {
    draw()
    fireEvent.click(await screen.findByText('Fix the flaky retry test', { selector: '.row-title' }))
    expect(await screen.findByText(/Fixed the flaky retry test/)).toBeTruthy()
  })

  it('runs a turn from a suggestion, asks for approval, and finishes after the answer', async () => {
    const store = draw()
    fireEvent.click(await screen.findByText('Research a topic, sourced'))
    expect(await screen.findByText('Needs your OK', {}, { timeout: 3000 })).toBeTruthy()
    expect(store.needsYouSessions.value).toHaveLength(1)
    expect(screen.getByLabelText('Stop')).toBeTruthy()
    fireEvent.click(screen.getByText('Approve all'))
    expect(await screen.findByText('Short answer', {}, { timeout: 3000 })).toBeTruthy()
    await waitFor(() => {
      expect(screen.queryByLabelText('Stop')).toBeNull()
    })
    expect(store.needsYouSessions.value).toHaveLength(0)
  })

  it('keeps the composer choices after the first send creates a chat', async () => {
    const store = draw(undefined, await coreWithDecisionModel())
    await screen.findByText('Compare local embedding models')
    fireEvent.click(screen.getByRole('button', { name: 'Mode and options' }))
    // Installed and unset: auto is on. Switching it off here is the choice that must be kept.
    const row = await screen.findByRole('menuitemcheckbox', { name: /Orchestrator mode/ })
    await waitFor(() => {
      expect(row.getAttribute('aria-checked')).toBe('true')
    })
    fireEvent.click(row)
    fireEvent.click(screen.getByRole('menuitemradio', { name: /^Research/ }))
    const box = screen.getByLabelText('Message')
    box.focus()
    fireEvent.input(box, { target: { value: 'research embedding models' } })
    fireEvent.keyDown(box, { key: 'Enter' })
    await waitFor(() => {
      expect(store.selectedId.value).not.toBeNull()
    })
    await screen.findByText('Needs your OK', {}, { timeout: 3000 })
    fireEvent.click(screen.getByRole('button', { name: 'Mode and options' }))
    expect(
      screen
        .getByRole('menuitemcheckbox', { name: /Orchestrator mode/ })
        .getAttribute('aria-checked'),
    ).toBe('false')
    expect(
      screen.getByRole('menuitemradio', { name: /^Research/ }).getAttribute('aria-checked'),
    ).toBe('true')
    expect(screen.getByLabelText('Message')).toBe(box)
  })

  it('types a message in the composer and stops a running turn', async () => {
    const store = draw()
    await screen.findByText('Compare local embedding models')
    const box = screen.getByLabelText('Message')
    fireEvent.input(box, { target: { value: 'research embedding models' } })
    fireEvent.keyDown(box, { key: 'Enter' })
    await screen.findByText('Needs your OK', {}, { timeout: 3000 })
    fireEvent.click(screen.getByLabelText('Stop'))
    await waitFor(
      () => {
        expect(store.threads.value.get(store.selectedId.value ?? '')?.[0]?.state).toBe('cancelled')
      },
      { timeout: 3000 },
    )
  })

  it('shows errors from the core', async () => {
    const store = draw()
    await screen.findByText('Compare local embedding models')
    store.error.value = 'The core said no'
    expect(await screen.findByRole('alert')).toBeTruthy()
  })

  const openSettings = async () => {
    await screen.findByText('Compare local embedding models')
    fireEvent.click(screen.getByLabelText('Settings'))
  }
  const goTo = (name: string) => {
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name }))
  }

  it('opens settings, edits them and saves', async () => {
    const store = draw()
    await openSettings()
    expect(screen.getByRole('dialog')).toBeTruthy()
    goTo('Models')
    fireEvent.click(screen.getByRole('tab', { name: 'Runtime' }))
    fireEvent.input(screen.getByLabelText('Runtime URL', { exact: false }), {
      target: { value: 'http://127.0.0.1:9999' },
    })
    fireEvent.click(screen.getByRole('tab', { name: 'Models' }))
    fireEvent.change(screen.getByLabelText('Model for Default'), {
      target: { value: 'gemma3:12b' },
    })
    goTo('Workspace folders')
    fireEvent.input(screen.getByLabelText('Workspace folders', { selector: 'textarea' }), {
      target: { value: ' ~/a \n\n ~/b ' },
    })
    goTo('Brain')
    expect(screen.getByText('Chosen in setup.')).toBeTruthy()
    goTo('Web search')
    fireEvent.click(screen.getByRole('switch', { name: 'Use local search tools' }))
    fireEvent.input(screen.getByLabelText('SearXNG URL', { exact: false }), {
      target: { value: 'http://localhost:8080' },
    })
    fireEvent.click(screen.getByText('Save'))
    await waitFor(() => {
      expect(store.settings.value?.runtime.baseUrl).toBe('http://127.0.0.1:9999')
    })
    expect(store.settings.value).toMatchObject({
      workspaceRoots: ['~/a', '~/b'],
      defaultModel: 'gemma3:12b',
      search: { ddgs: false, searxngUrl: 'http://localhost:8080' },
    })
  })

  it('turns computer use on and off from the settings page, off by default', async () => {
    const store = draw()
    await openSettings()
    goTo('Computer use')
    const box = screen.getByLabelText<HTMLInputElement>(/Let SIRUS use apps on this Mac/)
    expect(box.checked).toBe(false)
    fireEvent.click(box)
    fireEvent.click(screen.getByText('Save'))
    await waitFor(() => {
      expect(store.settings.value?.computerUse).toBe(true)
    })
    const again = screen.getByLabelText<HTMLInputElement>(/Let SIRUS use apps on this Mac/)
    expect(again.checked).toBe(true)
    fireEvent.click(again)
    fireEvent.click(screen.getByText('Save'))
    await waitFor(() => {
      expect(store.settings.value?.computerUse).toBe(false)
    })
  })

  it('turns screen reading on and off on its own, apart from computer use', async () => {
    const store = draw()
    await openSettings()
    goTo('Computer use')
    const box = screen.getByLabelText<HTMLInputElement>(/Let SIRUS see your screen when you ask/)
    expect(box.checked).toBe(false)
    expect(screen.getByText(/Never password managers or private windows/)).toBeTruthy()
    fireEvent.click(box)
    fireEvent.click(screen.getByText('Save'))
    await waitFor(() => {
      expect(store.settings.value?.screen).toEqual({ enabled: true })
    })
    expect(store.settings.value?.computerUse).not.toBe(true)
    fireEvent.click(screen.getByLabelText(/Let SIRUS use apps on this Mac/))
    fireEvent.click(screen.getByLabelText(/Let SIRUS see your screen when you ask/))
    fireEvent.click(screen.getByText('Save'))
    await waitFor(() => {
      expect(store.settings.value).toMatchObject({ computerUse: true, screen: { enabled: false } })
    })
  })

  it('picks a model per router role, toggles X, and clears a role', async () => {
    const store = draw()
    await openSettings()
    goTo('Models')
    fireEvent.click(screen.getByRole('tab', { name: 'Coder' }))
    fireEvent.change(screen.getByLabelText('Model for Coder'), { target: { value: 'gemma3:12b' } })
    goTo('Web search')
    fireEvent.click(screen.getByLabelText('Include X (Twitter) in social search'))
    fireEvent.click(screen.getByText('Save'))
    await waitFor(() => {
      expect(store.settings.value).toMatchObject({ socialX: true, roles: { coder: 'gemma3:12b' } })
    })
    goTo('Models')
    fireEvent.click(screen.getByRole('tab', { name: /Coder/ }))
    fireEvent.change(screen.getByLabelText('Model for Coder'), { target: { value: '' } })
    fireEvent.click(screen.getByText('Save'))
    await waitFor(() => {
      expect(store.settings.value?.roles).toBeUndefined()
    })
  })

  it('settings close on Escape and Home after confirming the discard, without saving', async () => {
    const store = draw()
    await openSettings()
    for (const close of [
      () => fireEvent.keyDown(document, { key: 'Escape' }),
      () => {
        goTo('Home')
      },
    ]) {
      if (screen.queryByRole('dialog') === null) fireEvent.click(screen.getByLabelText('Settings'))
      goTo('Computer use')
      fireEvent.click(screen.getByLabelText(/Let SIRUS use apps on this Mac/))
      close()
      // Unsaved edits are not dropped until the person says so.
      fireEvent.click(screen.getByText('Discard'))
      await waitFor(() => {
        expect(screen.queryByRole('dialog')).toBeNull()
      })
    }
    expect(store.settings.value?.computerUse).not.toBe(true)
    expect(store.settings.value?.runtime.baseUrl).toBe('http://127.0.0.1:11434')
  })

  it('clears optional settings when their fields are emptied', async () => {
    const store = draw()
    await openSettings()
    goTo('Models')
    fireEvent.change(screen.getByLabelText('Model for Default'), { target: { value: '' } })
    goTo('Shortcut')
    fireEvent.click(screen.getByText('Change shortcut'))
    fireEvent.input(screen.getByLabelText('Shortcut', { exact: false, selector: 'input' }), {
      target: { value: 'Control+Option+K' },
    })
    fireEvent.click(screen.getByText('Save'))
    await waitFor(() => {
      expect(store.settings.value?.shortcut).toBe('Control+Option+K')
    })
    expect(store.settings.value?.defaultModel).toBeUndefined()
  })

  it('moves a chat by dragging it onto another project', async () => {
    const store = draw()
    const row = (await screen.findByText('Summarize the paper stack')).closest(
      'button',
    ) as HTMLElement
    const group = screen
      .getAllByText('Code')
      .find((el) => el.closest('section') !== null)!
      .closest('section')!
    const transfer = { getData: () => 's_seed_3', setData: () => undefined, effectAllowed: '' }
    fireEvent.dragStart(row, { dataTransfer: transfer })
    fireEvent.drop(group, { dataTransfer: transfer })
    await waitFor(() => {
      expect(store.sessions.value.find((s) => s.id === 's_seed_3')?.projectId).toBe('p_code')
    })
  })

  it('New chat opens a blank draft and creates nothing until the first send', async () => {
    const store = draw()
    await screen.findByText('Compare local embedding models')
    const before = store.sessions.value.length
    fireEvent.click(screen.getByText('New chat', { selector: '.new-chat' }))
    fireEvent.click(screen.getByText('New chat', { selector: '.new-chat' }))
    fireEvent.click(screen.getByLabelText('New chat in Research'))
    expect(store.selectedId.value).toBeNull()
    expect(store.sessions.value).toHaveLength(before)
    expect(screen.getByRole('group', { name: 'Project constellation' })).toBeTruthy()
    fireEvent.input(screen.getByLabelText('Message'), { target: { value: 'hello there' } })
    fireEvent.click(screen.getByLabelText('Send'))
    await waitFor(() => {
      expect(store.sessions.value.some((s) => s.projectId === 'p_research')).toBe(true)
      expect(store.sessions.value.length).toBe(before + 1)
    })
  })

  it('states the sky and resumes the latest chat with Tab', async () => {
    const store = draw()
    await screen.findByText('Compare local embedding models')
    expect(screen.getByRole('heading', { level: 2 }).textContent).toMatch(/lit\.|clear\./)
    expect(store.selectedId.value).toBeNull()
    expect(screen.queryByText('Continue the conversation')).toBeNull()
    const box = screen.getByLabelText('Message')
    expect(screen.getByText(/^resume /)).toBeTruthy()
    fireEvent.keyDown(box, { key: 'Tab' })
    await waitFor(() => {
      expect(store.selectedId.value).not.toBeNull()
    })
    expect(screen.queryByText(/^resume /)).toBeNull()
  })

  it('the Needs you view replaces the main area and leaves when a chat is picked', async () => {
    draw()
    await screen.findByText('Compare local embedding models')
    fireEvent.click(screen.getByRole('button', { name: /Needs you/ }))
    expect(screen.getByRole('heading', { level: 1, name: 'Waiting on you' })).toBeTruthy()
    expect(screen.queryByText('What should we work on?')).toBeNull()
    fireEvent.click(screen.getByText('Fix the flaky retry test', { selector: '.row-title' }))
    await waitFor(() => {
      expect(screen.queryByRole('heading', { level: 1, name: 'Waiting on you' })).toBeNull()
    })
  })

  it('opens the Brain view from the sidebar and goes back to chats', async () => {
    draw()
    fireEvent.click(await screen.findByText('Brain', { selector: '.needs span' }))
    expect(await screen.findByLabelText('Search notes')).toBeTruthy()
    fireEvent.click(screen.getByText('Fix the flaky retry test', { selector: '.row-title' }))
    expect(screen.queryByLabelText('Search notes')).toBeNull()
  })

  it('Change brain opens the brain finder in place', async () => {
    draw()
    fireEvent.click(await screen.findByText('Brain', { selector: '.needs span' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Change brain' }))
    expect(await screen.findByRole('button', { name: 'Create a new brain' })).toBeTruthy()
  })
})
