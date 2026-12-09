// @vitest-environment happy-dom
import { cleanup, render, screen } from '@testing-library/preact'
import { h } from 'preact'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApprovalCard } from './ApprovalCard.js'
import { DiffView } from './DiffView.js'

afterEach(cleanup)

const DIFF = '--- a/Projects/P.md\n+++ b/Projects/P.md\n ## Status\n-old\n+<b>shipped</b>'

describe('DiffView', () => {
  it('tints added and removed lines and renders the text as text, not HTML', () => {
    const { container } = render(h(DiffView, { diff: DIFF }))
    expect(screen.getByText('Projects/P.md')).toBeTruthy()
    expect(container.querySelectorAll('.diff-add')).toHaveLength(1)
    expect(container.querySelectorAll('.diff-del')).toHaveLength(1)
    expect(container.querySelector('b')).toBeNull()
    expect(screen.getByText('<b>shipped</b>')).toBeTruthy()
  })
})

describe('ApprovalCard with a diff', () => {
  const request = {
    id: 'a1',
    title: 'Allow update_note?',
    summary: 'SIRUS wants to run: update_note.',
    items: [{ id: 'c1', label: 'update_note', risk: 'medium' as const, diff: DIFF }],
  }

  it('shows the change preview under the item', () => {
    render(h(ApprovalCard, { request, onAnswer: vi.fn() }))
    expect(screen.getByRole('group', { name: 'Changes to Projects/P.md' })).toBeTruthy()
  })

  it('shows none when the item has no diff', () => {
    const plain = { ...request, items: [{ id: 'c1', label: 'x', risk: 'low' as const }] }
    render(h(ApprovalCard, { request: plain, onAnswer: vi.fn() }))
    expect(screen.queryByRole('group')).toBeNull()
  })
})
