// @vitest-environment happy-dom
import { cleanup, render } from '@testing-library/preact'
import { h } from 'preact'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useRefreshOnFocus } from './use-refresh-on-focus.js'

function Probe(props: { refresh: () => void; active?: boolean; pollMs?: number }) {
  useRefreshOnFocus(props.refresh, props.active ?? true, props.pollMs)
  return null
}

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('useRefreshOnFocus', () => {
  it('refreshes when the window regains focus or becomes visible', () => {
    const refresh = vi.fn()
    render(h(Probe, { refresh }))
    window.dispatchEvent(new Event('focus'))
    expect(refresh).toHaveBeenCalledTimes(1)
    document.dispatchEvent(new Event('visibilitychange'))
    expect(refresh).toHaveBeenCalledTimes(2)
  })

  it('polls on the timer while mounted, and stops once it is gone', () => {
    const refresh = vi.fn()
    const view = render(h(Probe, { refresh, pollMs: 3000 }))
    vi.advanceTimersByTime(9000)
    expect(refresh).toHaveBeenCalledTimes(3)
    view.unmount()
    vi.advanceTimersByTime(9000)
    window.dispatchEvent(new Event('focus'))
    expect(refresh).toHaveBeenCalledTimes(3)
  })

  it('does nothing when it is not active, and without a poll interval does not poll', () => {
    const idle = vi.fn()
    render(h(Probe, { refresh: idle, active: false, pollMs: 100 }))
    vi.advanceTimersByTime(1000)
    window.dispatchEvent(new Event('focus'))
    expect(idle).not.toHaveBeenCalled()
    cleanup()
    const quiet = vi.fn()
    render(h(Probe, { refresh: quiet }))
    vi.advanceTimersByTime(10000)
    expect(quiet).not.toHaveBeenCalled()
  })
})
