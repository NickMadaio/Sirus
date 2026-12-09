// @vitest-environment happy-dom
import { cleanup, render, screen } from '@testing-library/preact'
import { h } from 'preact'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PromptBubble } from './turn-prompt-bubble.js'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function measureAs(scrollHeight: number, clientHeight: number): void {
  vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(scrollHeight)
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(clientHeight)
}

const LONG = 'x'.repeat(600)

describe('PromptBubble clamp', () => {
  it('shows the button and fade when the text overflows, even for a short guess', () => {
    measureAs(200, 100)
    const { container } = render(h(PromptBubble, { text: 'short' }))
    expect(screen.getByRole('button', { name: 'Show more' })).toBeTruthy()
    expect(container.querySelector('.prompt-clamped')).not.toBeNull()
  })

  it('removes both when a guessed-long prompt fits', () => {
    measureAs(100, 100)
    const { container } = render(h(PromptBubble, { text: LONG }))
    expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull()
    expect(container.querySelector('.prompt-clamped')).toBeNull()
  })

  it('re-measures on resize and disconnects on unmount', () => {
    measureAs(100, 100)
    let fire: () => void = () => undefined
    const disconnect = vi.fn()
    class FakeObserver {
      constructor(cb: () => void) {
        fire = cb
      }
      observe = vi.fn()
      disconnect = disconnect
    }
    vi.stubGlobal('ResizeObserver', FakeObserver)
    const { unmount } = render(h(PromptBubble, { text: 'short' }))
    expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull()
    measureAs(300, 100)
    fire()
    return Promise.resolve().then(() => {
      expect(screen.getByRole('button', { name: 'Show more' })).toBeTruthy()
      unmount()
      expect(disconnect).toHaveBeenCalled()
    })
  })
})

describe('PromptBubble skill chip', () => {
  it('names the skill the message was sent with', () => {
    measureAs(100, 100)
    render(h(PromptBubble, { text: 'for the diff', skill: 'commit-message' }))
    expect(screen.getByText('Skill: commit-message')).toBeTruthy()
  })

  it('shows no chip without a skill', () => {
    measureAs(100, 100)
    const { container } = render(h(PromptBubble, { text: 'hello' }))
    expect(container.querySelector('.prompt-skill')).toBeNull()
  })
})
