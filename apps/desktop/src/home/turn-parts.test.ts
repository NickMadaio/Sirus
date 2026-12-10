// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/preact'
import { h } from 'preact'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MODEL, fullTurn, stamp } from '../testing/events.js'
import { replayTurn } from '../state/reduce-turn.js'
import { PlanStrip } from './PlanStrip.js'
import { Timeline } from './Timeline.js'
import { TurnBlock } from './TurnBlock.js'

afterEach(cleanup)

const view = (n?: number) => {
  const result = replayTurn(fullTurn().slice(0, n))
  if (result === null) throw new Error('no view')
  return result
}

describe('PlanStrip', () => {
  it('shows "Step 2 of 2" and expands the checklist with statuses', () => {
    render(h(PlanStrip, { view: view(14) }))
    expect(screen.getByText('Step 2 of 2')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { expanded: false }))
    expect(screen.getByText('assumed')).toBeTruthy()
    expect(screen.getAllByText('done').length).toBe(1)
    expect(screen.getByText('running')).toBeTruthy()
  })

  it('renders nothing without a plan', () => {
    const { container } = render(h(PlanStrip, { view: view(1) }))
    expect(container.innerHTML).toBe('')
  })
})

describe('Timeline', () => {
  it('collapses tool cards by default and expands args, result and errors', () => {
    render(h(Timeline, { items: view().timeline }))
    expect(screen.queryByText(/"q"/)).toBeNull()
    fireEvent.click(screen.getByText('3 results', { selector: '.tool-line' }))
    expect(screen.getByText(/"q": "x"/)).toBeTruthy()
    expect(screen.getByText(/Treated as data/)).toBeTruthy()
    expect(screen.getByText('900 ms')).toBeTruthy()
    fireEvent.click(screen.getByText('nope', { selector: '.tool-line' }))
    expect(screen.getByText('It broke')).toBeTruthy()
    fireEvent.click(screen.getByText('3 results', { selector: '.tool-line' }))
    expect(screen.queryByText(/"q": "x"/)).toBeNull()
  })

  it('shows a spinner for a running tool and the label before a result', () => {
    render(h(Timeline, { items: view(6).timeline }))
    expect(screen.getByRole('status', { name: 'Running' })).toBeTruthy()
    expect(screen.getByText('Search', { selector: '.tool-line' })).toBeTruthy()
  })

  it('draws subtasks, notes and artifacts', () => {
    render(h(Timeline, { items: view().timeline }))
    expect(screen.getByText('Check')).toBeTruthy()
    expect(screen.getByText('checked')).toBeTruthy()
    expect(screen.getByText('Looking around')).toBeTruthy()
    expect(screen.getByText('a.md')).toBeTruthy()
  })

  it('draws the routing line quietly, apart from the other notes', () => {
    const events = stamp('t', [
      { type: 'turn.started', mode: 'chat', model: MODEL, text: 'x' },
      {
        type: 'progress.note',
        text: 'Routed by tev1:0.8b → research on qwen3.5:9b (82%)',
        routing: true,
      },
      { type: 'progress.note', text: 'Another note' },
    ])
    const routed = replayTurn(events)
    render(h(Timeline, { items: routed?.timeline ?? [] }))
    expect(screen.getByText('Routed by tev1:0.8b → research on qwen3.5:9b (82%)').className).toBe(
      'note note-route',
    )
    expect(screen.getByText('Another note').className).toBe('note')
  })

  it('shows a running subtask with its model', () => {
    render(h(Timeline, { items: view(11).timeline }))
    expect(screen.getByText('Working with qwen3:32b')).toBeTruthy()
  })

  it('opens a diff artifact by default with coloured lines', () => {
    const events = stamp('t', [
      { type: 'turn.started', mode: 'work', model: MODEL, text: 'x' },
      {
        type: 'artifact',
        artifact: {
          id: 'd',
          kind: 'diff',
          title: 'x.ts',
          content: '--- a\n+++ b\n@@ -1 +1 @@\n-old\n+new\n same',
        },
      },
    ])
    const v = replayTurn(events)
    render(h(Timeline, { items: v?.timeline ?? [] }))
    expect(screen.getByText('+new').className).toContain('diff-add')
    expect(screen.getByText('-old').className).toContain('diff-del')
    expect(screen.getByText('@@ -1 +1 @@').className).toContain('diff-hunk')
    expect(screen.getByText('+++ b').className).not.toContain('diff-add')
  })

  it('renders nothing for an empty timeline', () => {
    const { container } = render(h(Timeline, { items: [] }))
    expect(container.innerHTML).toBe('')
  })
})

describe('TurnBlock', () => {
  it('draws a finished turn: prompt, answer, sources, notes, stats', () => {
    render(h(TurnBlock, { view: view(), onAnswer: vi.fn() }))
    expect(screen.getByText('Do the thing')).toBeTruthy()
    expect(screen.getByText('done').closest('strong')).not.toBeNull()
    const link = screen.getByText('Doc').closest('a')
    expect(link?.getAttribute('href')).toBe('https://example.org/doc')
    expect(link?.getAttribute('rel')).toBe('noopener noreferrer')
    expect(screen.getByText('example.org')).toBeTruthy()
    expect(screen.getByText('Assumed')).toBeTruthy()
    expect(screen.getByText('Could not do')).toBeTruthy()
    expect(screen.getByText(/2 steps · 1 tool calls · 2.0k tokens · 12 s/)).toBeTruthy()
    expect(screen.queryByText('Working')).toBeNull()
  })

  it('marks the reply with real, accessible markup rather than generated content', () => {
    const { container } = render(h(TurnBlock, { view: view(), onAnswer: vi.fn() }))
    const mark = container.querySelector('.reply-mark')
    expect(mark?.getAttribute('aria-hidden')).toBe('true')
    expect(container.querySelector('.reply-name')?.textContent).toBe('SIRUS')
  })

  it('says Thinking only before anything has arrived, then Working once a plan starts', () => {
    const onAnswer = vi.fn()
    const { rerender } = render(h(TurnBlock, { view: view(2), onAnswer }))
    expect(screen.getByText('Thinking')).toBeTruthy()
    rerender(h(TurnBlock, { view: view(3), onAnswer }))
    expect(screen.queryByText('Thinking')).toBeNull()
    expect(screen.getByText('Working')).toBeTruthy()
  })

  it('shows Working while running, and the pending ask instead once there is one', () => {
    const onAnswer = vi.fn()
    const { rerender } = render(h(TurnBlock, { view: view(8), onAnswer }))
    expect(screen.getByText('Working')).toBeTruthy()
    rerender(h(TurnBlock, { view: view(17), onAnswer }))
    expect(screen.queryByText('Working')).toBeNull()
    fireEvent.click(screen.getByText('Deny'))
    expect(onAnswer).toHaveBeenCalledWith('turn_1', {
      askId: 'ask_1',
      kind: 'approval',
      decision: 'deny_all',
    })
  })

  it('draws the streaming draft with a caret instead of Thinking, then the final answer', () => {
    const start = [
      { type: 'turn.started', mode: 'chat', model: MODEL, text: 'q' },
      { type: 'turn.state', state: 'working' },
      { type: 'answer.delta', text: 'Hello', reset: true },
      { type: 'answer.delta', text: ' there' },
    ] as const
    const draftView = replayTurn(stamp('t', start))
    if (draftView === null) throw new Error('no view')
    const onAnswer = vi.fn()
    const { container, rerender } = render(h(TurnBlock, { view: draftView, onAnswer }))
    expect(screen.getByText('Hello there')).toBeTruthy()
    expect(container.querySelector('.answer-streaming')).not.toBeNull()
    expect(screen.queryByText('Thinking')).toBeNull()
    expect(screen.queryByText('Working')).toBeNull()
    rerender(h(TurnBlock, { view: view(), onAnswer }))
    expect(container.querySelector('.answer-streaming')).toBeNull()
  })

  it('does not link file sources or unsafe URLs', () => {
    const events = stamp('t', [
      { type: 'turn.started', mode: 'chat', model: MODEL, text: 'q' },
      {
        type: 'final',
        result: {
          summary: 'x',
          artifactIds: [],
          sources: [
            { n: 1, title: 'File', location: 'src/a.ts#L1', kind: 'file' },
            { n: 2, title: 'Bad', location: 'javascript:alert(1)', kind: 'web' },
          ],
          assumptions: [],
          couldNotDo: [],
          ending: 'failed',
          stats: {
            steps: 0,
            toolCalls: 0,
            repairs: 0,
            promptTokens: 0,
            evalTokens: 0,
            durationMs: 0,
          },
        },
      },
      {
        type: 'error',
        error: { code: 'internal', message: 'Boom', retryable: false },
        recoverable: false,
      },
      { type: 'turn.state', state: 'failed' },
    ])
    render(h(TurnBlock, { view: replayTurn(events) ?? view(), onAnswer: vi.fn() }))
    expect(document.querySelectorAll('a.source')).toHaveLength(0)
    expect(screen.getByRole('alert').textContent).toContain('Something went wrong')
    expect(screen.getByText('Boom').closest('details')).not.toBeNull()
    expect(screen.getByText(/Start a new chat/)).toBeTruthy()
    expect(screen.getByText('src/a.ts#L1')).toBeTruthy()
  })
})
