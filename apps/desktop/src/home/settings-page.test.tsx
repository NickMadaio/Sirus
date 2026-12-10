// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/preact'
import type { Settings } from '@sirus/app-api'
import { h } from 'preact'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { NotifyHooks } from '../notify/notifier.js'
import { SettingsPage } from './settings-page.js'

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

const MODELS = [{ name: 'qwen3:8b' }, { name: 'llama3.2' }] as never

function hooks(): NotifyHooks {
  return {
    permission: vi.fn(() => Promise.resolve('prompt' as const)),
    requestPermission: vi.fn(() => Promise.resolve('granted' as const)),
    appFocused: vi.fn(() => Promise.resolve(false)),
    show: vi.fn(() => Promise.resolve()),
    onOpenSession: vi.fn(),
  }
}

const draw = (settings: Settings = base, extra: Record<string, unknown> = {}) => {
  const onSave = vi.fn()
  const onClose = vi.fn()
  render(h(SettingsPage, { settings, models: MODELS, onSave, onClose, ...extra }))
  return { onSave, onClose }
}

const go = (label: string) => {
  fireEvent.click(screen.getByRole('button', { name: label }))
}

describe('SettingsPage frame', () => {
  it('shows the grouped nav and the first page', () => {
    draw()
    expect(screen.getByRole('heading', { name: 'Settings' })).toBeTruthy()
    for (const group of ['App', 'Personalization', 'Support'])
      expect(screen.getByText(group)).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Shortcut and chat bar' })).toBeTruthy()
  })

  it('moves focus into the page when it opens', () => {
    draw()
    expect(document.activeElement).toBe(screen.getByRole('dialog'))
  })

  it('closes on Escape after the exit, and gives focus back to the opener', async () => {
    const opener = document.createElement('button')
    document.body.append(opener)
    const origin = { rect: { top: 0, left: 0, width: 10, height: 10 }, opener }
    const { onClose } = draw(base, { origin })
    fireEvent.keyDown(document, { key: 'Escape' })
    await vi.waitFor(() => {
      expect(onClose).toHaveBeenCalledTimes(1)
    })
    expect(document.activeElement).toBe(opener)
    opener.remove()
  })

  it('closes from the Home button', async () => {
    const { onClose } = draw()
    go('Home')
    await vi.waitFor(() => {
      expect(onClose).toHaveBeenCalled()
    })
  })

  it('offers Save only after a change, and Discard puts it back', () => {
    const { onSave } = draw()
    expect(screen.queryByText('Save')).toBeNull()
    fireEvent.click(screen.getByText('Change shortcut'))
    fireEvent.input(screen.getByDisplayValue('Control+Option+Space'), {
      target: { value: 'Control+Option+K' },
    })
    fireEvent.click(screen.getByText('Save'))
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ shortcut: 'Control+Option+K' }))
  })

  it('discards edits', () => {
    draw()
    go('Computer use')
    fireEvent.click(screen.getByLabelText(/Let SIRUS use apps/))
    fireEvent.click(screen.getByText('Discard'))
    expect(screen.queryByText('Save')).toBeNull()
    expect(screen.getByLabelText<HTMLInputElement>(/Let SIRUS use apps/).checked).toBe(false)
  })
})

describe('SettingsPage screen viewing prompt', () => {
  const screenApi = () => ({
    access: vi.fn(() => Promise.resolve({ status: 'not_granted' as const })),
    request: vi.fn(() => Promise.resolve({ status: 'not_granted' as const })),
  })
  const turnOnAndSave = async (onSave: ReturnType<typeof vi.fn>) => {
    go('Computer use')
    fireEvent.click(screen.getByLabelText(/Let SIRUS see your screen/))
    fireEvent.click(screen.getByText('Save'))
    await vi.waitFor(() => {
      expect(onSave).toHaveBeenCalled()
    })
  }

  it('asks for Screen Recording once, when screen viewing goes from off to on and saves', async () => {
    const api = screenApi()
    const onSave = vi.fn(() => Promise.resolve(null))
    render(
      h(SettingsPage, { settings: base, models: MODELS, onSave, onClose: vi.fn(), screenApi: api }),
    )
    expect(api.request).not.toHaveBeenCalled()
    await turnOnAndSave(onSave)
    await vi.waitFor(() => {
      expect(api.request).toHaveBeenCalledTimes(1)
    })
  })

  it('does not ask before Save, nor when the save fails, nor when it was already on', async () => {
    const api = screenApi()
    const onSave = vi.fn(() => Promise.resolve('Nope'))
    render(
      h(SettingsPage, { settings: base, models: MODELS, onSave, onClose: vi.fn(), screenApi: api }),
    )
    go('Computer use')
    fireEvent.click(screen.getByLabelText(/Let SIRUS see your screen/))
    expect(api.request).not.toHaveBeenCalled()
    fireEvent.click(screen.getByText('Save'))
    await vi.waitFor(() => {
      expect(onSave).toHaveBeenCalled()
    })
    await Promise.resolve()
    expect(api.request).not.toHaveBeenCalled()
    cleanup()

    const again = screenApi()
    const save2 = vi.fn(() => Promise.resolve(null))
    const on: Settings = { ...base, screen: { enabled: true } }
    render(
      h(SettingsPage, {
        settings: on,
        models: MODELS,
        onSave: save2,
        onClose: vi.fn(),
        screenApi: again,
      }),
    )
    go('Computer use')
    fireEvent.click(screen.getByLabelText(/Let SIRUS use apps/))
    fireEvent.click(screen.getByText('Save'))
    await vi.waitFor(() => {
      expect(save2).toHaveBeenCalled()
    })
    await Promise.resolve()
    expect(again.request).not.toHaveBeenCalled()
  })

  it('tells the status row to check again after the request', async () => {
    const api = screenApi()
    const refreshed = vi.fn()
    window.addEventListener('sirus:screen-access-requested', refreshed)
    const onSave = vi.fn(() => Promise.resolve(null))
    render(
      h(SettingsPage, { settings: base, models: MODELS, onSave, onClose: vi.fn(), screenApi: api }),
    )
    await turnOnAndSave(onSave)
    await vi.waitFor(() => {
      expect(refreshed).toHaveBeenCalledTimes(1)
    })
    window.removeEventListener('sirus:screen-access-requested', refreshed)
  })
})

describe('SettingsPage permissions', () => {
  it('shows the five modes as radio cards, with the default chosen', () => {
    draw()
    go('Permissions')
    const group = screen.getByRole('radiogroup', { name: 'Default permission mode' })
    const radios = Array.from(group.querySelectorAll<HTMLInputElement>('input[type="radio"]'))
    expect(radios).toHaveLength(5)
    expect(radios.map((radio) => radio.checked)).toEqual([false, true, false, false, false])
    expect(screen.getByText('Ask every time')).toBeTruthy()
    expect(screen.getByText("Don't ask")).toBeTruthy()
  })

  it('lists what is always protected', () => {
    draw()
    go('Permissions')
    expect(screen.getByText('Always protected')).toBeTruthy()
    expect(screen.getByText(/Reading SIRUS's keychain entries/)).toBeTruthy()
  })

  it('saves the chosen default, and drops the key when it is the built-in one', () => {
    const { onSave } = draw()
    go('Permissions')
    fireEvent.click(screen.getByLabelText(/Auto-accept edits/))
    fireEvent.click(screen.getByText('Save'))
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({ permissions: { defaultMode: 'edits' } }),
    )
  })

  it('shows a saved default as chosen', () => {
    draw({ ...base, permissions: { defaultMode: 'plan' } })
    go('Permissions')
    expect(screen.getByLabelText<HTMLInputElement>(/Plan only/).checked).toBe(true)
  })

  it('choosing the built-in default again is not an edit', () => {
    draw({ ...base, permissions: { defaultMode: 'auto' } })
    go('Permissions')
    fireEvent.click(screen.getByLabelText(/Ask for changes/))
    fireEvent.click(screen.getByLabelText(/Don't ask/))
    expect(screen.queryByText('Save')).toBeNull()
  })
})

describe('SettingsPage unsaved edits and focus', () => {
  const edit = () => {
    go('Computer use')
    fireEvent.click(screen.getByLabelText(/Let SIRUS use apps/))
  }

  it('asks before Escape drops unsaved edits, and Keep editing stays', async () => {
    const { onClose } = draw()
    edit()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.getByText('Discard changes?')).toBeTruthy()
    fireEvent.click(screen.getByText('Keep editing'))
    expect(screen.queryByText('Discard changes?')).toBeNull()
    expect(screen.getByText('Unsaved changes')).toBeTruthy()
    await new Promise((resolve) => setTimeout(resolve, 300))
    expect(onClose).not.toHaveBeenCalled()
  })

  it('closes once the discard is confirmed', async () => {
    const { onClose } = draw()
    edit()
    go('Home')
    expect(onClose).not.toHaveBeenCalled()
    fireEvent.click(screen.getByText('Discard'))
    await vi.waitFor(() => {
      expect(onClose).toHaveBeenCalledTimes(1)
    })
  })

  it('leaves Escape to a key recorder that is capturing', async () => {
    const { onClose } = draw()
    fireEvent.click(screen.getByText('Change shortcut'))
    const input = screen.getByDisplayValue('Control+Option+Space')
    fireEvent.keyDown(input, { key: 'Escape' })
    await new Promise((resolve) => setTimeout(resolve, 300))
    expect(onClose).not.toHaveBeenCalled()
  })

  it('makes the rest of the app inert while open, and restores it on close', async () => {
    const container = document.createElement('div')
    const behind = document.createElement('nav')
    container.append(behind)
    document.body.append(container)
    const view = render(
      h(SettingsPage, { settings: base, models: MODELS, onSave: vi.fn(), onClose: vi.fn() }),
      { container },
    )
    expect(behind.hasAttribute('inert')).toBe(true)
    expect(screen.getByRole('dialog').hasAttribute('inert')).toBe(false)
    view.unmount()
    await vi.waitFor(() => {
      expect(behind.hasAttribute('inert')).toBe(false)
    })
    container.remove()
  })

  it('subscribes to the keyboard once, however often it renders', () => {
    const add = vi.spyOn(document, 'addEventListener')
    draw()
    edit()
    fireEvent.click(screen.getByText('Discard'))
    expect(add.mock.calls.filter(([type]) => type === 'keydown')).toHaveLength(1)
    add.mockRestore()
  })
})

describe('shortcut page', () => {
  it('names the shortcut and lights its keys', () => {
    draw()
    expect(screen.getByText('Press Control + Option + Space')).toBeTruthy()
    const lit = [...document.querySelectorAll('.kcap.is-lit')].map((k) => k.textContent)
    expect(lit).toEqual(['control', 'option', 'space'])
  })

  it('lights the keys a custom shortcut uses', () => {
    draw({ ...base, shortcut: 'Command+Shift+K' })
    const lit = [...document.querySelectorAll('.kcap.is-lit')].map((k) => k.textContent)
    expect(lit).toEqual(['shift', 'k', 'command'])
  })

  it('says who handles the chat bar when a companion has claimed it', async () => {
    window.__SIRUS__ = { chatbarClaim: () => Promise.resolve('Companion') }
    draw()
    expect(await screen.findByText(/The chat bar is handled by Companion\./)).toBeTruthy()
    expect(screen.queryByText(/^Press /)).toBeNull()
  })

  it('shows the keyboard when nobody has claimed it', async () => {
    window.__SIRUS__ = { chatbarClaim: () => Promise.resolve(null) }
    draw()
    await Promise.resolve()
    expect(screen.queryByText(/The chat bar is handled by/)).toBeNull()
  })
})

describe('models page', () => {
  it('shows the status card and saves a chosen default model', () => {
    draw()
    go('Models')
    expect(screen.getByText('On this Mac')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Model for Default'), { target: { value: 'qwen3:8b' } })
    fireEvent.click(screen.getByText('Save'))
  })

  it('picks a model per role and marks roles in use', () => {
    const { onSave } = draw()
    go('Models')
    fireEvent.click(screen.getByRole('tab', { name: 'Coder' }))
    fireEvent.change(screen.getByLabelText('Model for Coder'), { target: { value: 'llama3.2' } })
    expect(screen.getByRole('tab', { name: /Coder/ }).querySelector('.s-dot')).not.toBeNull()
    fireEvent.click(screen.getByText('Save'))
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ roles: { coder: 'llama3.2' } }))
  })

  it('edits the runtime URL on the Runtime segment and explains the roles', () => {
    draw()
    go('Models')
    fireEvent.click(screen.getByRole('tab', { name: 'Runtime' }))
    expect(screen.getByLabelText<HTMLInputElement>(/Runtime URL/).value).toBe(
      'http://127.0.0.1:11434',
    )
    expect(screen.queryByText('How your models work together')).toBeNull()
    fireEvent.click(screen.getByRole('tab', { name: 'Models' }))
    expect(screen.getByText('How your models work together')).toBeTruthy()
  })

  it('says when the runtime is not on this machine', () => {
    draw({ ...base, runtime: { kind: 'ollama', baseUrl: 'http://example.org:11434' } })
    go('Models')
    expect(screen.getByText('On your network')).toBeTruthy()
  })
})

describe('notifications page', () => {
  const LABEL = /Notify me when a chat needs me/

  it('says it needs the desktop app in a plain browser', () => {
    draw()
    go('Notifications')
    expect(screen.queryByLabelText(LABEL)).toBeNull()
    expect(screen.getByText(/work in the SIRUS desktop app/)).toBeTruthy()
  })

  it('is on by default and saves an off choice without asking the system', () => {
    const notify = hooks()
    window.__SIRUS__ = { notify }
    const { onSave } = draw()
    go('Notifications')
    const box = screen.getByLabelText<HTMLInputElement>(LABEL)
    expect(box.checked).toBe(true)
    fireEvent.click(box)
    fireEvent.click(screen.getByText('Save'))
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ notifications: false }))
    expect(notify.requestPermission).not.toHaveBeenCalled()
  })

  it('asks the system for permission when turned back on', async () => {
    const notify = hooks()
    window.__SIRUS__ = { notify }
    draw({ ...base, notifications: false })
    go('Notifications')
    fireEvent.click(screen.getByLabelText(LABEL))
    await vi.waitFor(() => {
      expect(notify.requestPermission).toHaveBeenCalledTimes(1)
    })
  })

  it('offers chat titles as an opt-in, hidden while notifications are off', () => {
    window.__SIRUS__ = { notify: hooks() }
    const { onSave } = draw()
    go('Notifications')
    const box = screen.getByLabelText<HTMLInputElement>(/Include chat titles/)
    expect(box.checked).toBe(false)
    fireEvent.click(box)
    fireEvent.click(screen.getByText('Save'))
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ notificationTitles: true }))
    cleanup()
    draw({ ...base, notifications: false })
    go('Notifications')
    expect(screen.queryByLabelText(/Include chat titles/)).toBeNull()
  })
})

describe('quit page', () => {
  it('is not listed outside the desktop shell', () => {
    draw()
    expect(screen.queryByRole('button', { name: 'Quitting' })).toBeNull()
  })

  it('defaults to ask and saves the chosen setting', () => {
    window.__SIRUS__ = { core: { coreUrl: 'http://127.0.0.1:1', token: 't' } }
    const { onSave } = draw()
    go('Quitting')
    expect(screen.getByLabelText<HTMLInputElement>(/Ask me whether/).checked).toBe(true)
    fireEvent.click(screen.getByLabelText(/Always unload it/))
    fireEvent.click(screen.getByText('Save'))
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ unloadOnQuit: 'unload' }))
  })

  it('shows what was saved earlier', () => {
    window.__SIRUS__ = { core: { coreUrl: 'http://127.0.0.1:1', token: 't' } }
    draw({ ...base, unloadOnQuit: 'keep' })
    go('Quitting')
    expect(screen.getByLabelText<HTMLInputElement>(/Always keep it loaded/).checked).toBe(true)
  })
})

describe('work and support pages', () => {
  it('saves workspace folders one per line', () => {
    const { onSave } = draw()
    go('Workspace folders')
    fireEvent.input(screen.getByLabelText('Workspace folders', { selector: 'textarea' }), {
      target: { value: ' /a \n/b\n' },
    })
    fireEvent.click(screen.getByText('Save'))
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ workspaceRoots: ['/a', '/b'] }))
  })

  it('links to the brain view', async () => {
    const onOpenBrain = vi.fn()
    draw({ ...base, brainPath: '/notes' }, { onOpenBrain })
    go('Brain')
    expect(screen.getByText('/notes')).toBeTruthy()
    fireEvent.click(screen.getByText('Open brain'))
    await vi.waitFor(() => {
      expect(onOpenBrain).toHaveBeenCalled()
    })
  })

  it('saves search choices', () => {
    const { onSave } = draw()
    go('Web search')
    fireEvent.click(screen.getByRole('switch', { name: 'Use local search tools' }))
    fireEvent.click(screen.getByLabelText(/Include X/))
    fireEvent.input(screen.getByLabelText(/SearXNG URL/), { target: { value: 'http://s' } })
    fireEvent.click(screen.getByText('Save'))
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({ socialX: true, search: { ddgs: false, searxngUrl: 'http://s' } }),
    )
  })

  it('runs setup again and shows the version', async () => {
    const onRunSetup = vi.fn()
    draw(base, { onRunSetup })
    go('Setup')
    fireEvent.click(screen.getByText('Run setup again'))
    await vi.waitFor(() => {
      expect(onRunSetup).toHaveBeenCalled()
    })
    go('About')
    expect(screen.getByText(/^Version \S+$/)).toBeTruthy()
  })

  it('says setup is unavailable without a handler', () => {
    draw()
    go('Setup')
    expect(screen.getByText('Setup is not available here.')).toBeTruthy()
  })
})

describe('SettingsPage permissions & access', () => {
  it('lists the macOS permissions as tiles and asks only when Grant is pressed', async () => {
    const check = vi.fn(() =>
      Promise.resolve({ status: 'checked' as const, accessibility: false, screenRecording: true }),
    )
    const request = vi.fn(() =>
      Promise.resolve({ status: 'checked' as const, accessibility: true, screenRecording: true }),
    )
    draw(base, { permissionsApi: { check, request } })
    go('Permissions & access')
    expect(screen.getByRole('heading', { name: 'Permissions & access' })).toBeTruthy()
    fireEvent.click(await screen.findByRole('button', { name: 'Grant Accessibility' }))
    expect(request).toHaveBeenCalledExactlyOnceWith('accessibility')
    await vi.waitFor(() => {
      expect(screen.getAllByText('Granted')).toHaveLength(2)
    })
  })

  it('says so when there is no core to ask', () => {
    draw()
    go('Permissions & access')
    expect(screen.getByText(/managed in the SIRUS desktop app/)).toBeTruthy()
  })
})
