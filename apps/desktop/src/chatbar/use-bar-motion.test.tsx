// @vitest-environment happy-dom
import { act, cleanup, render } from '@testing-library/preact'
import { h } from 'preact'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { EXIT_MS, useBarMotion, type BarMotion } from './use-bar-motion.js'

let latest: BarMotion | undefined

function Probe({ hide }: { readonly hide: () => void }) {
  latest = useBarMotion(hide)
  return h('div', null)
}

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  latest = undefined
})

describe('useBarMotion', () => {
  it('plays the exit, then hides once', async () => {
    const hide = vi.fn()
    render(h(Probe, { hide }))
    await act(() => {
      latest?.requestHide()
      latest?.requestHide()
    })
    expect(latest?.closing).toBe(true)
    expect(hide).not.toHaveBeenCalled()
    await act(() => {
      vi.advanceTimersByTime(EXIT_MS)
    })
    expect(hide).toHaveBeenCalledOnce()
  })

  it('replays the entrance when the window is shown again', async () => {
    render(h(Probe, { hide: vi.fn() }))
    await act(() => {
      latest?.requestHide()
    })
    const before = latest?.openKey ?? 0
    await act(() => {
      window.dispatchEvent(new Event('focus'))
    })
    expect(latest?.closing).toBe(false)
    expect(latest?.openKey).toBe(before + 1)
  })

  it('hides at once when motion is reduced', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }))
    const hide = vi.fn()
    render(h(Probe, { hide }))
    await act(() => {
      latest?.requestHide()
    })
    expect(hide).toHaveBeenCalledOnce()
    expect(latest?.closing).toBe(false)
  })
})
