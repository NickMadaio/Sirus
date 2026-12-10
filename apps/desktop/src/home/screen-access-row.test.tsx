// @vitest-environment happy-dom
import type { ScreenAccess } from '@sirus/app-api'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact'
import { h } from 'preact'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ScreenAccessRow, SCREEN_HINT, screenStatusLabel } from './screen-access-row.js'

afterEach(() => {
  cleanup()
  delete window.__SIRUS__
})

const answering = (status: ScreenAccess['status']) =>
  vi.fn(() => Promise.resolve({ status } as ScreenAccess))

describe('ScreenAccessRow', () => {
  it('says not yet, hints at the rebuild, and opens the right pane from the button', async () => {
    const openScreenSettings = vi.fn(() => Promise.resolve())
    window.__SIRUS__ = { openScreenSettings }
    render(h(ScreenAccessRow, { access: answering('not_granted') }))
    expect(await screen.findByText('Screen Recording: not yet')).toBeTruthy()
    expect(screen.getByText(SCREEN_HINT)).toBeTruthy()
    expect(SCREEN_HINT).toContain('rebuilt SIRUS')
    fireEvent.click(screen.getByRole('button', { name: 'Open Screen Recording settings' }))
    expect(openScreenSettings).toHaveBeenCalledOnce()
  })

  it('says allowed and offers no button', async () => {
    window.__SIRUS__ = { openScreenSettings: vi.fn(() => Promise.resolve()) }
    render(h(ScreenAccessRow, { access: answering('allowed') }))
    expect(await screen.findByText('Screen Recording: allowed')).toBeTruthy()
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('shows why when the core cannot say, and asks again when the window is focused', async () => {
    const access = vi.fn(() =>
      Promise.resolve({ status: 'unavailable', detail: 'Screen viewing is off.' } as ScreenAccess),
    )
    render(h(ScreenAccessRow, { access }))
    expect(await screen.findByText(/Screen viewing is off\./)).toBeTruthy()
    window.dispatchEvent(new Event('focus'))
    await waitFor(() => {
      expect(access).toHaveBeenCalledTimes(2)
    })
  })

  it('checks again when the settings page says the prompt was raised', async () => {
    const access = answering('not_granted')
    render(h(ScreenAccessRow, { access }))
    await screen.findByText('Screen Recording: not yet')
    window.dispatchEvent(new Event('sirus:screen-access-requested'))
    await waitFor(() => {
      expect(access).toHaveBeenCalledTimes(2)
    })
  })

  it('labels each answer', () => {
    expect(screenStatusLabel(null)).toMatch(/checking/)
    expect(screenStatusLabel({ status: 'unavailable' })).toMatch(/unknown/)
  })
})
