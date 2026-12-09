// @vitest-environment happy-dom
import { cleanup, render, screen } from '@testing-library/preact'
import { h } from 'preact'
import { afterEach, describe, expect, it } from 'vitest'
import { ErrorNote } from './ErrorNote.js'
import { Thinking } from './Thinking.js'
import { ToolProgress } from './ToolProgress.js'

afterEach(cleanup)

describe('ToolProgress', () => {
  it('renders nothing for an empty list', () => {
    const { container } = render(h(ToolProgress, { items: [] }))
    expect(container.querySelector('.progress')).toBeNull()
  })

  it('shows the newest items with their status, and folds older ones', () => {
    const items = ['a', 'b', 'c', 'd'].map((label, i) => ({
      label,
      status: i === 3 ? ('running' as const) : ('done' as const),
    }))
    const { container } = render(h(ToolProgress, { items, limit: 2 }))
    expect(screen.getByText('+2 earlier')).toBeTruthy()
    expect(screen.queryByText('a')).toBeNull()
    expect(container.querySelector('.progress-running .progress-label')?.textContent).toBe('d')
    expect(container.querySelectorAll('.progress-done')).toHaveLength(1)
  })
})

describe('ToolProgress text', () => {
  it('separates the status from the label for screen readers', () => {
    const { container } = render(
      h(ToolProgress, { items: [{ label: 'Read the test', status: 'done' }] }),
    )
    expect(container.querySelector('.progress-item')?.textContent).toBe('Read the test, done')
    expect(container.querySelector('.progress')?.getAttribute('aria-relevant')).toBe(
      'additions text',
    )
  })
})

describe('Thinking', () => {
  it('announces a label as a status', () => {
    render(h(Thinking, { label: 'Thinking' }))
    expect(screen.getByRole('status').textContent).toContain('Thinking')
  })
})

describe('ErrorNote', () => {
  it('shows the message and a next step', () => {
    render(h(ErrorNote, { message: 'No route to Ollama', code: 'provider_unreachable' }))
    expect(screen.getByRole('alert').textContent).toContain('No route to Ollama')
    expect(screen.getByText(/Check that Ollama is running/)).toBeTruthy()
  })

  it('gives no retry hint for errors that are not a failed turn', () => {
    const { container } = render(h(ErrorNote, { message: 'Could not save settings' }))
    expect(container.querySelector('.error-hint')).toBeNull()
  })
})
