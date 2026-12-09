import { describe, expect, it } from 'vitest'
import { chat } from './fixtures.testing.js'
import { condenseToolOutputs } from './condense.js'

const big = Array.from({ length: 40 }, (_, i) => `line ${String(i)}`).join('\n')

describe('condenseToolOutputs', () => {
  it('replaces tool output older than the last turns with a stub', () => {
    const history = chat(6, 1, { tool: big })
    const result = condenseToolOutputs(history, {
      nonce: 'nonce-0001',
      lastTurn: 6,
      keepRecentTurns: 2,
      minChars: 100,
    })
    expect(result.count).toBe(4)
    const tools = result.history.filter((m) => m.role === 'tool')
    expect(tools).toHaveLength(6)
    expect(tools[0]?.content).toBe('[tool output condensed: 40 lines; ask to re-run]')
    expect(tools[5]?.content).toBe(big)
    expect(tools[4]?.content).toBe(big)
  })

  it('keeps the call id and name so the pair stays whole', () => {
    const result = condenseToolOutputs(chat(4, 1, { tool: big }), {
      nonce: 'nonce-0001',
      lastTurn: 4,
      keepRecentTurns: 1,
      minChars: 100,
    })
    const first = result.history.find((m) => m.role === 'tool')
    expect(first).toMatchObject({ toolCallId: 'call_1', name: 'read_file' })
  })

  it('leaves short output and already condensed output alone', () => {
    const history = chat(4, 1, { tool: 'tiny' })
    const first = condenseToolOutputs(history, {
      nonce: 'nonce-0001',
      lastTurn: 4,
      keepRecentTurns: 1,
      minChars: 100,
    })
    expect(first.count).toBe(0)
    expect(first.history).toEqual(history)
    const once = condenseToolOutputs(chat(4, 1, { tool: big }), {
      nonce: 'nonce-0001',
      lastTurn: 4,
      keepRecentTurns: 1,
      minChars: 10,
    })
    const twice = condenseToolOutputs(once.history, {
      nonce: 'nonce-0001',
      lastTurn: 4,
      keepRecentTurns: 1,
      minChars: 10,
    })
    expect(twice.count).toBe(0)
  })

  it('does not change its input', () => {
    const history = chat(4, 1, { tool: big })
    const copy = JSON.stringify(history)
    condenseToolOutputs(history, {
      nonce: 'nonce-0001',
      lastTurn: 4,
      keepRecentTurns: 1,
      minChars: 100,
    })
    expect(JSON.stringify(history)).toBe(copy)
  })
})
