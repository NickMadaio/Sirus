import { describe, expect, it } from 'vitest'
import { breadcrumbMessage } from './breadcrumb.js'
import { chat, exchange } from './fixtures.testing.js'
import { layoutHistory } from './layout.js'

describe('layoutHistory', () => {
  it('splits a history into turns numbered back from the last completed turn', () => {
    const groups = layoutHistory(chat(3), 3)
    expect(groups.map((g) => (g.kind === 'turn' ? g.number : 'b'))).toEqual([1, 2, 3])
  })

  it('numbers from the end when older turns were trimmed away', () => {
    const groups = layoutHistory(chat(3), 10)
    expect(groups.map((g) => (g.kind === 'turn' ? g.number : 'b'))).toEqual([8, 9, 10])
  })

  it('keeps a tool call with its result in one turn', () => {
    const groups = layoutHistory([...exchange(1, { tool: 'data' }), ...exchange(2)], 2)
    expect(groups[0]?.messages.map((m) => m.role)).toEqual([
      'user',
      'assistant',
      'tool',
      'assistant',
    ])
  })

  it('treats a breadcrumb as its own group and numbers the head by its range', () => {
    const crumb = breadcrumbMessage({ sessionId: 's', from: 1, to: 4, summary: 'x' })
    const history = [{ role: 'user' as const, content: 'first' }, crumb, ...chat(2, 5)]
    const groups = layoutHistory(history, 6)
    expect(groups.map((g) => g.kind)).toEqual(['turn', 'breadcrumb', 'turn', 'turn'])
    const numbers = groups.flatMap((g) => (g.kind === 'turn' ? [g.number] : []))
    expect(numbers).toEqual([1, 5, 6])
  })

  it('puts messages before the first user message into a leading turn', () => {
    const groups = layoutHistory([{ role: 'assistant', content: 'stray' }, ...chat(1)], 2)
    expect(groups).toHaveLength(2)
  })

  it('flattens back to the same messages', () => {
    const history = [...chat(2, 1, { tool: 'x' }), ...chat(2, 3)]
    expect(layoutHistory(history, 4).flatMap((g) => g.messages)).toEqual(history)
  })
})
