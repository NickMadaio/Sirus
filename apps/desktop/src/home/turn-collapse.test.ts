// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/preact'
import { h } from 'preact'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fullTurn } from '../testing/events.js'
import { replayTurn } from '../state/reduce-turn.js'
import { TurnBlock } from './TurnBlock.js'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

const view = (n?: number) => {
  const result = replayTurn(fullTurn().slice(0, n))
  if (result === null) throw new Error('no view')
  return result
}

const noop = () => undefined

describe('worked collapse', () => {
  it('folds a finished turn behind a Worked for line and toggles it', () => {
    const finished = view()
    const { container } = render(h(TurnBlock, { view: finished, onAnswer: noop }))
    const toggle = screen.getByRole('button', { name: /^Worked for / })
    expect(toggle.textContent).toMatch(/· \d+ steps?$/)
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    expect(container.querySelector('.plan')).toBeNull()
    expect(container.querySelector('.stats')).not.toBeNull()
    fireEvent.click(toggle)
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    expect(container.querySelector('.plan')).not.toBeNull()
    fireEvent.click(toggle)
    expect(container.querySelector('.plan')).toBeNull()
  })

  it('shows everything while the turn is still running', () => {
    const { container } = render(h(TurnBlock, { view: view(14), onAnswer: noop }))
    expect(screen.queryByRole('button', { name: /^Worked for / })).toBeNull()
    expect(container.querySelector('.plan')).not.toBeNull()
  })
})

describe('long prompts', () => {
  const longView = () => ({ ...view(), prompt: 'line\n'.repeat(12) })

  it('clamps a long prompt and toggles Show more / Show less', () => {
    vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(300)
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(100)
    const { container } = render(h(TurnBlock, { view: longView(), onAnswer: noop }))
    expect(container.querySelector('.prompt-clamped')).not.toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Show more' }))
    expect(container.querySelector('.prompt-clamped')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Show less' }))
    expect(container.querySelector('.prompt-clamped')).not.toBeNull()
  })

  it('leaves a short prompt alone', () => {
    const { container } = render(h(TurnBlock, { view: view(), onAnswer: noop }))
    expect(container.querySelector('.prompt-more')).toBeNull()
  })
})
