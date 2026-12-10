// @vitest-environment happy-dom
import type { ComputerPermissions } from '@sirus/app-api'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/preact'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PermissionsPanel } from './PermissionsPanel.js'
import type { PermissionsApi } from './types.js'

const checked = (accessibility: boolean, screenRecording: boolean): ComputerPermissions => ({
  status: 'checked',
  accessibility,
  screenRecording,
})

function fakeApi(initial: ComputerPermissions) {
  let now = initial
  const check = vi.fn(() => Promise.resolve(now))
  const request = vi.fn((kind: 'accessibility' | 'screenRecording') => {
    now =
      now.status === 'checked'
        ? { ...now, [kind]: kind === 'accessibility' ? true : now.screenRecording }
        : now
    return Promise.resolve(now)
  })
  const reset = vi.fn(() => {
    now = checked(false, false)
    return Promise.resolve(now)
  })
  const api: PermissionsApi = { check, request, reset }
  return { api, check, request, reset, set: (next: ComputerPermissions) => (now = next) }
}

const tile = (name: string): HTMLElement => screen.getByRole('listitem', { name })

beforeEach(() => {
  window.__SIRUS__ = {}
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  delete window.__SIRUS__
})

describe('PermissionsPanel', () => {
  it('lists each permission with its status, and only looks: it never asks', async () => {
    const fake = fakeApi(checked(true, false))
    render(<PermissionsPanel api={fake.api} />)
    await waitFor(() => {
      expect(within(tile('Accessibility')).getByText('Granted')).toBeTruthy()
    })
    expect(within(tile('Screen Recording')).getByText('Not granted')).toBeTruthy()
    expect(within(tile('Accessibility')).queryByRole('button', { name: /Grant/ })).toBeNull()
    expect(fake.request).not.toHaveBeenCalled()
  })

  it('Grant asks for exactly that permission and shows the new status', async () => {
    const fake = fakeApi(checked(false, false))
    render(<PermissionsPanel api={fake.api} />)
    const grant = await screen.findByRole('button', { name: 'Grant Accessibility' })
    fireEvent.click(grant)
    expect(fake.request).toHaveBeenCalledExactlyOnceWith('accessibility')
    await waitFor(() => {
      expect(within(tile('Accessibility')).getByText('Granted')).toBeTruthy()
    })
    expect(within(tile('Screen Recording')).getByText('Not granted')).toBeTruthy()
  })

  it('opens the matching System Settings pane', async () => {
    const openPrivacySettings = vi.fn(() => Promise.resolve())
    window.__SIRUS__ = { openPrivacySettings }
    render(<PermissionsPanel api={fakeApi(checked(false, false)).api} />)
    fireEvent.click(
      await screen.findByRole('button', { name: 'Open System Settings for Screen Recording' }),
    )
    expect(openPrivacySettings).toHaveBeenCalledWith('screenRecording')
  })

  it('looks again when the window regains focus, and on a timer, without ever asking', async () => {
    vi.useFakeTimers()
    const fake = fakeApi(checked(false, false))
    render(<PermissionsPanel api={fake.api} />)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0)
    })
    const first = fake.check.mock.calls.length
    fake.set(checked(true, true))
    await act(async () => {
      window.dispatchEvent(new Event('focus'))
      await vi.advanceTimersByTimeAsync(0)
    })
    expect(fake.check.mock.calls.length).toBeGreaterThan(first)
    expect(within(tile('Accessibility')).getByText('Granted')).toBeTruthy()
    const afterFocus = fake.check.mock.calls.length
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3100)
    })
    expect(fake.check.mock.calls.length).toBeGreaterThan(afterFocus)
    expect(fake.request).not.toHaveBeenCalled()
  })

  it('says what to do when a switch is on but macOS still refuses, and Reset asks it to forget', async () => {
    window.__SIRUS__ = { openPrivacySettings: vi.fn(() => Promise.resolve()) }
    const fake = fakeApi(checked(true, false))
    render(<PermissionsPanel api={fake.api} />)
    fireEvent.click(
      await screen.findByRole('button', { name: 'Open System Settings for Screen Recording' }),
    )
    expect(screen.queryByRole('button', { name: /Reset/ })).toBeNull()
    await act(() => {
      window.dispatchEvent(new Event('focus'))
    })
    const row = tile('Screen Recording')
    await waitFor(() => {
      expect(within(row).getByText(/older build/)).toBeTruthy()
    })
    expect(fake.reset).not.toHaveBeenCalled()
    fireEvent.click(within(row).getByRole('button', { name: 'Reset and ask again' }))
    expect(fake.reset).toHaveBeenCalledOnce()
  })

  it('does not start another look while one is still pending', async () => {
    vi.useFakeTimers()
    let finish: (value: ComputerPermissions) => void = () => undefined
    const check = vi.fn(
      () =>
        new Promise<ComputerPermissions>((resolve) => {
          finish = resolve
        }),
    )
    render(<PermissionsPanel api={{ check, request: vi.fn(), reset: vi.fn() }} />)
    await act(async () => {
      window.dispatchEvent(new Event('focus'))
      window.dispatchEvent(new Event('focus'))
      await vi.advanceTimersByTimeAsync(10_000)
    })
    expect(check).toHaveBeenCalledTimes(1)
    await act(async () => {
      finish(checked(true, true))
      await vi.advanceTimersByTimeAsync(3100)
    })
    expect(check.mock.calls.length).toBeGreaterThan(1)
  })

  it('explains why a permission cannot be looked at, and offers no Grant', async () => {
    const api: PermissionsApi = {
      check: () =>
        Promise.resolve({ status: 'unavailable', reason: 'The SIRUS helper was not found.' }),
      request: vi.fn(),
      reset: vi.fn(),
    }
    render(<PermissionsPanel api={api} />)
    expect(await screen.findAllByText('The SIRUS helper was not found.')).toHaveLength(2)
    expect(screen.queryByRole('button', { name: /Grant/ })).toBeNull()
  })

  it('shows Notifications only where the app can notify, and Grant asks the system', async () => {
    const requestPermission = vi.fn(() => Promise.resolve('granted' as const))
    window.__SIRUS__ = {
      notify: {
        permission: () => Promise.resolve('prompt' as const),
        requestPermission,
        appFocused: () => Promise.resolve(false),
        show: () => Promise.resolve(),
        onOpenSession: () => undefined,
      },
    }
    render(<PermissionsPanel api={fakeApi(checked(true, true)).api} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Grant Notifications' }))
    expect(requestPermission).toHaveBeenCalledOnce()
    await waitFor(() => {
      expect(within(tile('Notifications')).getByText('Granted')).toBeTruthy()
    })
  })

  it('leaves Notifications out of a plain browser', async () => {
    render(<PermissionsPanel api={fakeApi(checked(true, true)).api} />)
    await screen.findByRole('listitem', { name: 'Accessibility' })
    expect(screen.queryByRole('listitem', { name: 'Notifications' })).toBeNull()
  })

  it('shows a refused request as a readable error', async () => {
    const api: PermissionsApi = {
      check: () => Promise.resolve(checked(false, false)),
      request: () => Promise.reject(new Error('The helper did not answer.')),
      reset: vi.fn(),
    }
    render(<PermissionsPanel api={api} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Grant Accessibility' }))
    expect((await screen.findByRole('alert')).textContent).toContain('The helper did not answer.')
  })
})
