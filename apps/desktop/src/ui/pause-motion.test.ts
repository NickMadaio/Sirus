// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { shouldPause, watchPaused } from './pause-motion.js'

afterEach(() => {
  document.documentElement.removeAttribute('data-paused')
  vi.restoreAllMocks()
})

describe('shouldPause', () => {
  it('pauses when hidden or unfocused, not otherwise', () => {
    expect(shouldPause({ hidden: true, hasFocus: () => true })).toBe(true)
    expect(shouldPause({ hidden: false, hasFocus: () => false })).toBe(true)
    expect(shouldPause({ hidden: false, hasFocus: () => true })).toBe(false)
  })
})

describe('watchPaused', () => {
  it('follows focus and blur, and stops when told', () => {
    const focus = vi.spyOn(document, 'hasFocus')
    focus.mockReturnValue(true)
    const stop = watchPaused()
    expect(document.documentElement.hasAttribute('data-paused')).toBe(false)

    focus.mockReturnValue(false)
    window.dispatchEvent(new Event('blur'))
    expect(document.documentElement.hasAttribute('data-paused')).toBe(true)

    focus.mockReturnValue(true)
    window.dispatchEvent(new Event('focus'))
    expect(document.documentElement.hasAttribute('data-paused')).toBe(false)

    stop()
    focus.mockReturnValue(false)
    window.dispatchEvent(new Event('blur'))
    expect(document.documentElement.hasAttribute('data-paused')).toBe(false)
  })
})
