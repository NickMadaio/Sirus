// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/preact'
import type { Settings } from '@sirus/app-api'
import { h } from 'preact'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { NotifyHooks } from '../notify/notifier.js'
import { SettingsSheet } from './SettingsSheet.js'

afterEach(() => {
  cleanup()
  delete window.__SIRUS__
})

const base: Settings = {
  runtime: { kind: 'ollama', baseUrl: 'http://127.0.0.1:11434' },
  orchestrator: false,
  search: { ddgs: true },
  shortcut: 'Control+Option+Space',
  workspaceRoots: [],
}

function hooks(permission: 'granted' | 'prompt' = 'prompt'): NotifyHooks {
  return {
    permission: vi.fn(() => Promise.resolve(permission)),
    requestPermission: vi.fn(() => Promise.resolve('granted' as const)),
    appFocused: vi.fn(() => Promise.resolve(false)),
    show: vi.fn(() => Promise.resolve()),
    onOpenSession: vi.fn(),
  }
}

const draw = (settings: Settings = base) => {
  const onSave = vi.fn()
  render(h(SettingsSheet, { settings, models: [], onSave, onClose: vi.fn() }))
  return onSave
}

const LABEL = /Notify me when a chat needs me/

describe('SettingsSheet notifications toggle', () => {
  it('is not shown in a plain browser, where there is nothing to notify with', () => {
    draw()
    expect(screen.queryByText(LABEL)).toBeNull()
  })

  it('is on by default and saves an off choice without asking the system anything', () => {
    const notify = hooks()
    window.__SIRUS__ = { notify }
    const onSave = draw()
    const box = screen.getByLabelText<HTMLInputElement>(LABEL)
    expect(box.checked).toBe(true)
    fireEvent.click(box)
    fireEvent.click(screen.getByText('Save'))
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ notifications: false }))
    expect(notify.permission).not.toHaveBeenCalled()
    expect(notify.requestPermission).not.toHaveBeenCalled()
  })

  it('asks the system for permission when the user turns it back on', async () => {
    const notify = hooks('prompt')
    window.__SIRUS__ = { notify }
    draw({ ...base, notifications: false })
    fireEvent.click(screen.getByLabelText(LABEL))
    await vi.waitFor(() => {
      expect(notify.requestPermission).toHaveBeenCalledTimes(1)
    })
  })
})

describe('SettingsSheet notification titles', () => {
  const TITLES = /Include chat titles/

  it('is off by default, saves an opt-in, and hides while notifications are off', () => {
    window.__SIRUS__ = { notify: hooks() }
    const onSave = draw()
    const box = screen.getByLabelText<HTMLInputElement>(TITLES)
    expect(box.checked).toBe(false)
    fireEvent.click(box)
    fireEvent.click(screen.getByText('Save'))
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ notificationTitles: true }))
  })

  it('is not offered when notifications are off', () => {
    window.__SIRUS__ = { notify: hooks() }
    draw({ ...base, notifications: false })
    expect(screen.queryByLabelText(TITLES)).toBeNull()
  })
})

describe('SettingsSheet quit choice', () => {
  const QUIT = /When I quit SIRUS/

  it('is not shown outside the desktop shell', () => {
    draw()
    expect(screen.queryByLabelText(QUIT)).toBeNull()
  })

  it('shows Ask by default and saves the chosen setting', () => {
    window.__SIRUS__ = { core: { coreUrl: 'http://127.0.0.1:1', token: 't' } }
    const onSave = draw()
    const select = screen.getByLabelText<HTMLSelectElement>(QUIT)
    expect(select.value).toBe('ask')
    fireEvent.change(select, { target: { value: 'unload' } })
    fireEvent.click(screen.getByText('Save'))
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ unloadOnQuit: 'unload' }))
  })

  it('shows what was saved earlier', () => {
    window.__SIRUS__ = { core: { coreUrl: 'http://127.0.0.1:1', token: 't' } }
    draw({ ...base, unloadOnQuit: 'keep' })
    expect(screen.getByLabelText<HTMLSelectElement>(QUIT).value).toBe('keep')
  })
})

describe('SettingsSheet chat bar owner', () => {
  const NOTE = /The chat bar is handled by Companion\./

  it('says who handles the chat bar when a companion has claimed it', async () => {
    window.__SIRUS__ = { chatbarClaim: () => Promise.resolve('Companion') }
    draw()
    expect(await screen.findByText(NOTE)).toBeTruthy()
  })

  it('says nothing when nobody has, or in a plain browser', async () => {
    draw()
    window.__SIRUS__ = { chatbarClaim: () => Promise.resolve(null) }
    cleanup()
    draw()
    await Promise.resolve()
    expect(screen.queryByText(/The chat bar is handled by/)).toBeNull()
  })
})
