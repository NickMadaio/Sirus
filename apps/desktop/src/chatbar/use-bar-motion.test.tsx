// @vitest-environment happy-dom
import { act, cleanup, render } from '@testing-library/preact'
import { h } from 'preact'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CHATBAR_SHOWN_EVENT } from '../ui/bridge.js'
import { EXIT_FALLBACK_MS, SETTLE_MS, useBarMotion, type BarMotion } from './use-bar-motion.js'

let latest: BarMotion | undefined

function Probe({ hide }: { readonly hide: () => void }) {
  latest = useBarMotion(hide)
  return h('div', null)
}

const shown = (): void => {
  window.dispatchEvent(new Event(CHATBAR_SHOWN_EVENT))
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
  it('finishes the exit on animationend, hides once, and ignores the fallback timer', async () => {
    const hide = vi.fn()
    render(h(Probe, { hide }))
    await act(() => {
      latest?.requestHide()
      latest?.requestHide()
    })
    expect(latest?.closing).toBe(true)
    expect(hide).not.toHaveBeenCalled()
    await act(() => {
      latest?.onExitEnd()
    })
    expect(hide).toHaveBeenCalledOnce()
    await act(() => {
      vi.advanceTimersByTime(EXIT_FALLBACK_MS)
    })
    expect(hide).toHaveBeenCalledOnce()
  })

  it('hides from the fallback timer when no animationend arrives', async () => {
    const hide = vi.fn()
    render(h(Probe, { hide }))
    await act(() => {
      latest?.requestHide()
    })
    await act(() => {
      vi.advanceTimersByTime(EXIT_FALLBACK_MS)
    })
    expect(hide).toHaveBeenCalledOnce()
  })

  it('Escape, then blur and refocus, still hides and never replays the entrance', async () => {
    const hide = vi.fn()
    render(h(Probe, { hide }))
    const before = latest?.openKey
    await act(() => {
      latest?.requestHide()
    })
    await act(() => {
      window.dispatchEvent(new Event('blur'))
      window.dispatchEvent(new Event('focus'))
    })
    expect(latest?.closing).toBe(true)
    expect(latest?.openKey).toBe(before)
    await act(() => {
      vi.advanceTimersByTime(EXIT_FALLBACK_MS)
    })
    expect(hide).toHaveBeenCalledOnce()
  })

  it('is visible again after hiding, even when no show event arrives', async () => {
    render(h(Probe, { hide: vi.fn() }))
    await act(() => {
      latest?.requestHide()
      latest?.onExitEnd()
    })
    await act(() => {
      vi.advanceTimersByTime(SETTLE_MS)
    })
    expect(latest?.closing).toBe(false)
  })

  it('replays the entrance and clears closing on the shell show event', async () => {
    render(h(Probe, { hide: vi.fn() }))
    const before = latest?.openKey ?? 0
    await act(() => {
      shown()
    })
    expect(latest?.openKey).toBe(before + 1)
    expect(latest?.closing).toBe(false)
  })

  it('hides at once when motion is reduced', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }))
    const hide = vi.fn()
    render(h(Probe, { hide }))
    await act(() => {
      latest?.requestHide()
    })
    expect(hide).toHaveBeenCalledOnce()
  })

  it('still hides when it unmounts mid-exit', async () => {
    const hide = vi.fn()
    render(h(Probe, { hide }))
    await act(() => {
      latest?.requestHide()
    })
    await act(() => {
      cleanup()
    })
    expect(hide).toHaveBeenCalledOnce()
  })
})
