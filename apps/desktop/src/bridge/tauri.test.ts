// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildBridge, inTauri, installTauriBridge, type TauriDeps } from './tauri.js'

const CORE = { coreUrl: 'http://127.0.0.1:4321', token: 'tok' }

function fakeDeps(overrides: Partial<TauriDeps> = {}): TauriDeps {
  return {
    invoke: vi.fn((command: string) =>
      Promise.resolve(command === 'core_info' ? CORE : undefined),
    ) as never,
    listen: vi.fn(() => Promise.resolve(undefined)),
    ...overrides,
  }
}

afterEach(() => {
  delete window.__SIRUS__
  delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__
  document.body.className = ''
  document.body.innerHTML = ''
})

describe('tauri bridge', () => {
  it('does nothing in a plain browser', async () => {
    const deps = fakeDeps()
    await installTauriBridge(window, deps)
    expect(inTauri()).toBe(false)
    expect(window.__SIRUS__).toBeUndefined()
    expect(deps.invoke).not.toHaveBeenCalled()
  })

  it('sets the core address and the hooks inside the shell', async () => {
    ;(window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {}
    const deps = fakeDeps()
    await installTauriBridge(window, deps)
    const hooks = window.__SIRUS__
    expect(hooks?.core).toEqual(CORE)
    expect(hooks?.config).toEqual({ baseUrl: CORE.coreUrl, token: 'tok' })
    hooks?.hide?.()
    hooks?.toggleChatbar?.()
    hooks?.openHome?.()
    expect(deps.invoke).toHaveBeenCalledWith('hide_window')
    expect(deps.invoke).toHaveBeenCalledWith('toggle_chatbar')
    expect(deps.invoke).toHaveBeenCalledWith('open_home')
  })

  it('opens the brain folder through a command that takes no path', async () => {
    const deps = fakeDeps()
    await buildBridge(deps, undefined).openBrainFolder?.()
    expect(deps.invoke).toHaveBeenCalledWith('open_brain_folder')
  })

  it('reveals a project folder by passing its path to the shell', async () => {
    const deps = fakeDeps()
    await buildBridge(deps, undefined).revealFolder?.('/Users/x/code')
    expect(deps.invoke).toHaveBeenCalledWith('reveal_folder', { path: '/Users/x/code' })
  })

  it('opens the Screen Recording pane through a command that takes no argument', async () => {
    const deps = fakeDeps()
    await buildBridge(deps, undefined).openScreenSettings?.()
    expect(deps.invoke).toHaveBeenCalledWith('open_screen_settings')
  })

  it('opens a named privacy pane, passing only its name', async () => {
    const deps = fakeDeps()
    await buildBridge(deps, undefined).openPrivacySettings?.('accessibility')
    expect(deps.invoke).toHaveBeenCalledWith('open_privacy_settings', { pane: 'accessibility' })
  })

  it('asks the shell who owns the chat bar, and treats a refusal as nobody', async () => {
    const owned = fakeDeps({ invoke: vi.fn(() => Promise.resolve('Companion')) as never })
    await expect(buildBridge(owned, undefined).chatbarClaim?.()).resolves.toBe('Companion')
    const free = fakeDeps({ invoke: vi.fn(() => Promise.resolve(null)) as never })
    await expect(buildBridge(free, undefined).chatbarClaim?.()).resolves.toBeNull()
    const broken = fakeDeps({ invoke: vi.fn(() => Promise.reject(new Error('no'))) })
    await expect(buildBridge(broken, undefined).chatbarClaim?.()).resolves.toBeNull()
    expect(owned.invoke).toHaveBeenCalledWith('chatbar_claim')
  })

  it('asks the shell for a folder and returns only a usable path', async () => {
    const answers: unknown[] = ['/Users/me/Notes', null, '', 42]
    const deps = fakeDeps({ invoke: vi.fn(() => Promise.resolve(answers.shift())) as never })
    const pick = buildBridge(deps, undefined).pickFolder
    expect(await pick?.()).toBe('/Users/me/Notes')
    expect(deps.invoke).toHaveBeenCalledWith('pick_folder')
    expect(await pick?.()).toBeNull()
    await expect(pick?.()).rejects.toThrow(/folder/)
    await expect(pick?.()).rejects.toThrow(/folder/)
  })

  it('passes a failed folder open back to the caller', async () => {
    const deps = fakeDeps({ invoke: vi.fn(() => Promise.reject(new Error('no drive'))) })
    await expect(buildBridge(deps, undefined).openBrainFolder?.()).rejects.toThrow('no drive')
  })

  it('maps the notification hooks onto the Rust commands', async () => {
    const handlers: Record<string, (payload: unknown) => void> = {}
    const deps = fakeDeps({
      listen: vi.fn((name: string, handler: (payload: unknown) => void) => {
        handlers[name] = handler
        return Promise.resolve(undefined)
      }),
    })
    const notify = buildBridge(deps, undefined).notify
    await notify?.permission()
    await notify?.requestPermission()
    await notify?.appFocused()
    await notify?.show({ title: 'SIRUS', body: 'Done.', sessionId: 's1' })
    expect(deps.invoke).toHaveBeenCalledWith('notify_permission')
    expect(deps.invoke).toHaveBeenCalledWith('notify_request_permission')
    expect(deps.invoke).toHaveBeenCalledWith('app_focused')
    expect(deps.invoke).toHaveBeenCalledWith('notify_show', {
      title: 'SIRUS',
      body: 'Done.',
      sessionId: 's1',
    })
    const opened = vi.fn()
    notify?.onOpenSession(opened)
    handlers['sirus://open-session']?.('s9')
    handlers['sirus://open-session']?.({ not: 'a string' })
    expect(opened).toHaveBeenCalledTimes(1)
    expect(opened).toHaveBeenCalledWith('s9')
  })

  it('still installs the hooks when the core never answers', () => {
    const deps = fakeDeps({ invoke: vi.fn(() => Promise.reject(new Error('down'))) })
    const hooks = buildBridge(deps, undefined)
    expect(hooks.core).toBeUndefined()
    expect(() => hooks.hide?.()).not.toThrow()
  })

  it('re-focuses the chat bar input on blur while shown', async () => {
    vi.useFakeTimers()
    ;(window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {}
    document.body.className = 'win-chatbar'
    document.body.innerHTML = '<div id="app"><input id="q" /></div>'
    const handlers = new Map<string, (payload: unknown) => void>()
    const deps = fakeDeps({
      listen: vi.fn((name: string, handler: (payload: unknown) => void) => {
        handlers.set(name, handler)
        return Promise.resolve()
      }),
    })
    await installTauriBridge(window, deps)
    const input = document.querySelector<HTMLInputElement>('#q')
    if (input === null) throw new Error('missing input')
    const onShown = vi.fn()
    window.addEventListener('sirus:chatbar-shown', onShown)
    handlers.get('sirus://chatbar-shown')?.(null)
    expect(onShown).toHaveBeenCalledOnce()
    window.removeEventListener('sirus:chatbar-shown', onShown)
    expect(document.activeElement).toBe(input)
    input.blur()
    window.dispatchEvent(new Event('blur'))
    vi.runAllTimers()
    expect(document.activeElement).toBe(input)
    handlers.get('sirus://chatbar-hidden')?.(null)
    input.blur()
    window.dispatchEvent(new Event('blur'))
    vi.runAllTimers()
    expect(document.activeElement).not.toBe(input)
    vi.useRealTimers()
  })

  it('does not pull focus out of a menu that is open in the chat bar', async () => {
    vi.useFakeTimers()
    ;(window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {}
    document.body.className = 'win-chatbar'
    document.body.innerHTML =
      '<div id="app"><input id="q" /><ul role="menu"><li><button id="row">Row</button></li></ul></div>'
    const handlers = new Map<string, (payload: unknown) => void>()
    const deps = fakeDeps({
      listen: vi.fn((name: string, handler: (payload: unknown) => void) => {
        handlers.set(name, handler)
        return Promise.resolve()
      }),
    })
    await installTauriBridge(window, deps)
    handlers.get('sirus://chatbar-shown')?.(null)
    vi.runAllTimers()
    const row = document.querySelector<HTMLElement>('#row')
    if (row === null) throw new Error('missing row')
    row.focus()
    document.dispatchEvent(new FocusEvent('focusout', { bubbles: true }))
    window.dispatchEvent(new Event('blur'))
    vi.runAllTimers()
    expect(document.activeElement).toBe(row)
    vi.useRealTimers()
  })

  it('shows a shortcut registration failure in home', async () => {
    ;(window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {}
    document.body.className = 'win-home'
    const deps = fakeDeps({
      invoke: vi.fn((command: string) =>
        Promise.resolve(command === 'core_info' ? CORE : 'Shortcut taken'),
      ) as never,
    })
    await installTauriBridge(window, deps)
    await Promise.resolve()
    expect(document.querySelector('.shell-alert')?.textContent).toBe('Shortcut taken')
  })
})
