// @vitest-environment happy-dom
import { cleanup, render, screen } from '@testing-library/preact'
import { h } from 'preact'
import { afterEach, describe, expect, it } from 'vitest'
import { ErrorNote } from './ErrorNote.js'

afterEach(cleanup)

describe('ErrorNote', () => {
  it('shows a short title and hint, with the raw message inside Details', () => {
    render(h(ErrorNote, { code: 'timeout', message: 'deadline exceeded after 120000ms' }))
    expect(screen.getByRole('alert')).toBeTruthy()
    expect(screen.getByText('The model took too long')).toBeTruthy()
    const details = screen.getByText('Details').closest('details')
    expect(details?.hasAttribute('open')).toBe(false)
    expect(details?.querySelector('pre')?.textContent).toBe('deadline exceeded after 120000ms')
  })

  it('omits Details when the message is empty and falls back on unknown codes', () => {
    render(h(ErrorNote, { code: 'internal', message: '' }))
    expect(screen.getByText('Something went wrong')).toBeTruthy()
    expect(screen.queryByText('Details')).toBeNull()
  })
})
