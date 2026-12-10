// @vitest-environment happy-dom
import { cleanup, render, screen } from '@testing-library/preact'
import { h } from 'preact'
import { afterEach, describe, expect, it } from 'vitest'
import { MODEL, stamp } from '../testing/events.js'
import { replayTurn } from '../state/reduce-turn.js'
import { RouteChip } from './RouteChip.js'
import { chipParts } from './route-chip.js'
import { TurnBlock } from './TurnBlock.js'

afterEach(cleanup)

const decided = {
  by: 'decision',
  decider: 'tev1:0.8b',
  skill: 'research',
  model: 'qwen3.5:9b',
  confidence: 0.824,
} as const
const rules = {
  by: 'rules',
  skill: 'research',
  model: 'qwen3.5:9b',
  reason: 'orchestrator: warming up',
} as const

describe('chipParts', () => {
  it('names the decision model, the skill, the model that ran and the confidence', () => {
    expect(chipParts(decided, 'qwen3.5:9b')).toEqual({
      text: '◆ tev1 → research · qwen3.5:9b · 82%',
      title: 'Routed by tev1:0.8b → research on qwen3.5:9b (82%)',
    })
  })

  it('says Rules when they decided, with the reason on hover', () => {
    expect(chipParts(rules, 'qwen3.5:9b')).toEqual({
      text: 'Rules → research · qwen3.5:9b',
      title: 'Rules picked research (orchestrator: warming up)',
    })
  })

  it('always names the model that actually ran, not the one the route first chose', () => {
    expect(chipParts(rules, 'other:27b').text).toBe('Rules → research · other:27b')
  })
})

describe('the chip at the top of a turn', () => {
  const events = (route: unknown, later: unknown[] = []) =>
    stamp('t', [
      { type: 'turn.started', mode: 'chat', model: MODEL, text: 'x' },
      { type: 'progress.note', text: 'Routed', routing: true, route },
      ...later,
    ] as Parameters<typeof stamp>[1])

  it('shows above the work, with the reason as its title', () => {
    const view = replayTurn(events(rules))
    if (view === null) throw new Error('no view')
    render(h(TurnBlock, { view, onAnswer: () => undefined }))
    const chip = screen.getByLabelText('How this turn was routed')
    expect(chip.textContent).toBe(`Rules → research · ${MODEL.name}`)
    expect(chip.getAttribute('title')).toBe('Rules picked research (orchestrator: warming up)')
  })

  it('follows the model: a later note naming another model changes the chip and the footer', () => {
    const view = replayTurn(
      events(rules, [
        {
          type: 'progress.note',
          text: 'Using big:27b.',
          model: { provider: 'ollama', name: 'big:27b' },
        },
      ]),
    )
    expect(view?.model).toBe('big:27b')
    if (view === null) throw new Error('no view')
    render(h(RouteChip, { view }))
    expect(screen.getByLabelText('How this turn was routed').textContent).toBe(
      'Rules → research · big:27b',
    )
  })

  it('is absent when nothing routed the turn', () => {
    const view = replayTurn(
      stamp('t', [{ type: 'turn.started', mode: 'chat', model: MODEL, text: 'x' }]),
    )
    if (view === null) throw new Error('no view')
    const { container } = render(h(RouteChip, { view }))
    expect(container.innerHTML).toBe('')
  })
})
