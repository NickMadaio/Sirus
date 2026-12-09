// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/preact'
import { h } from 'preact'
import { afterEach, describe, expect, it } from 'vitest'
import type { ToolCardView } from '../state/turn-view.js'
import { iconForTool, ToolIcon } from '../ui/icons.js'
import { ToolCard } from './ToolCard.js'

afterEach(cleanup)

const card = (over: Partial<ToolCardView>): ToolCardView => ({
  kind: 'tool',
  callId: 'c',
  name: 'front_app',
  label: 'Checking the front app',
  args: {},
  status: 'ok',
  summary: 'Safari',
  ...over,
})

describe('ToolCard for awareness and memory tools', () => {
  it('shows the finished title instead of the raw summary', () => {
    render(h(ToolCard, { card: card({}) }))
    expect(screen.getByText('Checked the front app', { selector: '.tool-line' })).toBeTruthy()
  })

  it('keeps the running label while the call runs', () => {
    render(h(ToolCard, { card: card({ status: 'running', summary: undefined as never }) }))
    expect(screen.getByText('Checking the front app', { selector: '.tool-line' })).toBeTruthy()
  })

  it('lists found paths with home as ~, as text', () => {
    const paths = ['/Users/pat/Documents/<i>a</i>.txt', '/tmp/x.txt']
    const { container } = render(
      h(ToolCard, {
        card: card({ name: 'find_files', args: { query: 'a' }, paths, summary: paths[0] ?? '' }),
      }),
    )
    fireEvent.click(screen.getByText('Searched files for “a”', { selector: '.tool-line' }))
    expect(screen.getByText('~/Documents/<i>a</i>.txt')).toBeTruthy()
    expect(screen.getByText('/tmp/x.txt')).toBeTruthy()
    expect(container.querySelector('i')).toBeNull()
  })

  it('gives every new tool its own icon', () => {
    const names = [
      'front_app',
      'running_apps',
      'system_status',
      'find_files',
      'look_at_screen',
      'recall',
      'read_note',
      'remember',
      'update_note',
      'use_skill',
      'read_skill_file',
    ]
    expect(names.every((name) => iconForTool(name) !== ToolIcon)).toBe(true)
  })
})

describe('ToolCard for searches and the browser', () => {
  it('shows which source answered as a badge', () => {
    render(
      h(ToolCard, { card: card({ name: 'web_search', source: 'browser', summary: '5 results' }) }),
    )
    expect(screen.getByText('via browser', { selector: '.tool-badge' })).toBeTruthy()
  })

  it('has no badge without a source, and a title and icon for browser steps', () => {
    render(h(ToolCard, { card: card({ name: 'web_search', summary: '5 results' }) }))
    expect(document.querySelector('.tool-badge')).toBeNull()
    cleanup()
    render(h(ToolCard, { card: card({ name: 'browser_open', args: { url: 'https://a.test/x' } }) }))
    expect(screen.getByText('Opened a.test', { selector: '.tool-line' })).toBeTruthy()
    expect(iconForTool('browser_open')).not.toBe(ToolIcon)
    expect(iconForTool('browser_read')).not.toBe(ToolIcon)
  })
})
