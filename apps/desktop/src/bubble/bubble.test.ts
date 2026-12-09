// @vitest-environment happy-dom
/* eslint-disable @typescript-eslint/no-misused-spread -- tests poke at partial doubles */
import type { SessionSummary } from '@sirus/app-api'
import { cleanup, fireEvent, render, screen } from '@testing-library/preact'
import { h } from 'preact'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMockCore } from '../mock/mock-core.js'
import { createStore } from '../state/store.js'
import { Bubble } from './Bubble.js'

beforeEach(() => {
  HTMLElement.prototype.setPointerCapture = () => undefined
  HTMLElement.prototype.releasePointerCapture = () => undefined
  HTMLElement.prototype.hasPointerCapture = () => true
})
afterEach(() => {
  cleanup()
  delete window.__SIRUS__
})

function draw(sessions: SessionSummary[] = [], forced?: 'working') {
  const store = createStore(createMockCore({ speed: Infinity, empty: true }))
  store.sessions.value = sessions
  render(h(Bubble, { store, forced }))
  return screen.getByRole('button')
}

const press = (
  el: Element,
  type: 'pointerDown' | 'pointerMove' | 'pointerUp' | 'pointerCancel',
  x = 0,
  y = 0,
) => fireEvent[type](el, { screenX: x, screenY: y, pointerId: 1 })

describe('Bubble', () => {
  it('reflects the state of the chats', () => {
    const orb = draw([
      {
        id: 'a',
        title: 'A',
        projectId: 'p',
        state: 'waiting_approval',
        updatedAt: new Date().toISOString(),
        lastNote: 'Pick one',
      },
    ])
    expect(orb.getAttribute('aria-label')).toBe('SIRUS needs you')
    expect(screen.getByText('Pick one')).toBeTruthy()
    expect(document.querySelector('.orb-badge')).not.toBeNull()
  })

  it('can be pinned to a mode and shows a check when done', () => {
    draw([], 'working')
    expect(screen.getByRole('button').getAttribute('aria-label')).toBe('SIRUS is working')
    cleanup()
    draw([
      { id: 'a', title: 'A', projectId: 'p', state: 'done', updatedAt: new Date().toISOString() },
    ])
    expect(screen.getByRole('button').getAttribute('aria-label')).toBe('SIRUS finished')
    expect(document.querySelector('.orb-core svg')).not.toBeNull()
  })

  it('a click (no movement) opens the chat bar through the shell', () => {
    const showChatBar = vi.fn()
    const drag = { begin: vi.fn(), move: vi.fn(), end: vi.fn() }
    window.__SIRUS__ = { showChatBar, drag }
    const orb = draw()
    press(orb, 'pointerDown', 100, 100)
    press(orb, 'pointerMove', 102, 101)
    press(orb, 'pointerUp')
    expect(showChatBar).toHaveBeenCalledOnce()
    expect(drag.begin).not.toHaveBeenCalled()
  })

  it('a drag moves the window by the offset from the press, and does not open the bar', () => {
    const showChatBar = vi.fn()
    const drag = { begin: vi.fn(), move: vi.fn(), end: vi.fn() }
    window.__SIRUS__ = { showChatBar, drag }
    const orb = draw()
    press(orb, 'pointerDown', 100, 100)
    press(orb, 'pointerMove', 120, 100)
    expect(document.querySelector('.bubble-dragging')).not.toBeNull()
    press(orb, 'pointerMove', 160, 90)
    press(orb, 'pointerUp')
    expect(drag.begin).toHaveBeenCalledOnce()
    // Moves are coalesced per frame; the release flushes the latest offset first.
    expect(drag.move).toHaveBeenLastCalledWith(60, -10)
    expect(drag.end).toHaveBeenCalledOnce()
    expect(drag.end.mock.invocationCallOrder[0]).toBeGreaterThan(
      drag.move.mock.invocationCallOrder.at(-1) ?? Infinity,
    )
    expect(showChatBar).not.toHaveBeenCalled()
    expect(document.querySelector('.bubble-dragging')).toBeNull()
  })

  it('sends a coalesced move on the next animation frame during a drag', async () => {
    const drag = { begin: vi.fn(), move: vi.fn(), end: vi.fn() }
    window.__SIRUS__ = { drag }
    const orb = draw()
    press(orb, 'pointerDown', 0, 0)
    press(orb, 'pointerMove', 30, 0)
    press(orb, 'pointerMove', 40, 5)
    await new Promise((resolve) => requestAnimationFrame(resolve))
    expect(drag.move).toHaveBeenCalledOnce()
    expect(drag.move).toHaveBeenCalledWith(40, 5)
    press(orb, 'pointerCancel')
    expect(drag.end).toHaveBeenCalledOnce()
  })

  it('a dragged bubble with no shell hook does nothing and a cancel resets', () => {
    const orb = draw()
    press(orb, 'pointerDown', 0, 0)
    press(orb, 'pointerMove', 50, 0)
    press(orb, 'pointerCancel')
    press(orb, 'pointerUp')
    expect(document.querySelector('.bubble-dragging')).toBeNull()
  })

  it('keyboard activation opens the chat bar; pointer clicks do not double up', () => {
    const showChatBar = vi.fn()
    window.__SIRUS__ = { showChatBar }
    const orb = draw()
    fireEvent.click(orb, { detail: 0 })
    fireEvent.click(orb, { detail: 1 })
    expect(showChatBar).toHaveBeenCalledOnce()
  })

  it('without a shell, opens chatbar.html in place', () => {
    const assign = vi.fn()
    const original = window.location
    Object.defineProperty(window, 'location', {
      value: { ...original, assign, search: '?mock=1' },
      configurable: true,
    })
    const orb = draw()
    fireEvent.click(orb, { detail: 0 })
    expect(assign).toHaveBeenCalledWith('chatbar.html?mock=1')
    Object.defineProperty(window, 'location', { value: original, configurable: true })
  })
})
