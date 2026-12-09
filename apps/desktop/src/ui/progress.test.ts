import { describe, expect, it } from 'vitest'
import type { TimelineItem, ToolCardView } from '../state/turn-view.js'
import { planItems, toolItems, trimItems } from './progress.js'

const tool = (callId: string, status: ToolCardView['status'], label = callId): ToolCardView => ({
  kind: 'tool',
  callId,
  name: 'read_file',
  label,
  args: {},
  status,
})

describe('toolItems', () => {
  it('maps tool cards to label and status, and ignores everything else', () => {
    const timeline: readonly TimelineItem[] = [
      tool('a', 'ok', 'Read the test'),
      { kind: 'note', seq: 1, text: 'thinking aloud' },
      tool('b', 'running', 'Run the tests'),
      tool('c', 'error'),
      tool('d', 'denied'),
      tool('e', 'cancelled'),
    ]
    expect(toolItems(timeline)).toEqual([
      { label: 'Read the test', status: 'done' },
      { label: 'Run the tests', status: 'running' },
      { label: 'c', status: 'failed' },
      { label: 'd', status: 'failed' },
      { label: 'e', status: 'skipped' },
    ])
  })

  it('is empty without tool calls', () => {
    expect(toolItems([])).toEqual([])
  })
})

describe('planItems', () => {
  it('maps plan steps and is empty without a plan', () => {
    expect(planItems(null)).toEqual([])
    const plan = {
      risk: 'low',
      waitsForApproval: false,
      steps: [
        { id: 's1', title: 'One', status: 'done' },
        { id: 's2', title: 'Two', status: 'pending' },
      ],
    } as const
    expect(planItems(plan)).toEqual([
      { label: 'One', status: 'done' },
      { label: 'Two', status: 'pending' },
    ])
  })
})

describe('trimItems', () => {
  const items = ['a', 'b', 'c', 'd', 'e'].map((label) => ({ label, status: 'done' as const }))

  it('keeps the newest items and counts the rest', () => {
    const trimmed = trimItems(items, 3)
    expect(trimmed.shown.map((i) => i.label)).toEqual(['c', 'd', 'e'])
    expect(trimmed.hidden).toBe(2)
  })

  it('shows everything when it fits, and never returns a negative count', () => {
    expect(trimItems(items, 9)).toEqual({ shown: items, hidden: 0 })
    expect(trimItems(items, 0).shown).toEqual([])
  })

  it('does not mutate its input', () => {
    const copy = [...items]
    trimItems(items, 2)
    expect(items).toEqual(copy)
  })
})
