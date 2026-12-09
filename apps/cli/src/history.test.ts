import type { ChatMessage, TurnEvent } from '@sirus/contracts'
import { describe, expect, it } from 'vitest'
import { exchangeMessages, trimHistory } from './history.js'

const ts = '2026-12-09T10:00:00.000Z'
const base = { turnId: 't1', ts }

function event(seq: number, payload: Record<string, unknown>): TurnEvent {
  return { ...base, seq, ...payload } as TurnEvent
}

const user = (content: string): ChatMessage => ({ role: 'user', content })
const assistant = (content: string): ChatMessage => ({ role: 'assistant', content })

describe('exchangeMessages', () => {
  it('keeps the tool calls and their results between the question and the answer', () => {
    const events = [
      event(0, {
        type: 'tool.call',
        callId: 'c1',
        name: 'calculate',
        label: 'x',
        args: { e: '1' },
        stepId: 's1',
      }),
      event(1, {
        type: 'tool.call',
        callId: 'c2',
        name: 'lookup',
        label: 'y',
        args: {},
        stepId: 's1',
      }),
      event(2, {
        type: 'tool.result',
        callId: 'c1',
        status: 'ok',
        summary: '391',
        untrusted: false,
        durationMs: 1,
      }),
      event(3, {
        type: 'tool.result',
        callId: 'c2',
        status: 'error',
        summary: 'no such item',
        untrusted: false,
        durationMs: 1,
      }),
      event(4, {
        type: 'tool.call',
        callId: 'c3',
        name: 'calculate',
        label: 'z',
        args: {},
        stepId: 's2',
      }),
      event(5, {
        type: 'tool.result',
        callId: 'c3',
        status: 'ok',
        summary: '4',
        untrusted: false,
        durationMs: 1,
      }),
    ]
    const messages = exchangeMessages('q', events, 'done')
    expect(messages).toEqual([
      user('q'),
      {
        role: 'assistant',
        content: '',
        toolCalls: [
          { id: 'c1', name: 'calculate', arguments: { e: '1' } },
          { id: 'c2', name: 'lookup', arguments: {} },
        ],
      },
      { role: 'tool', content: '391', toolCallId: 'c1', name: 'calculate' },
      { role: 'tool', content: 'no such item', toolCallId: 'c2', name: 'lookup' },
      {
        role: 'assistant',
        content: '',
        toolCalls: [{ id: 'c3', name: 'calculate', arguments: {} }],
      },
      { role: 'tool', content: '4', toolCallId: 'c3', name: 'calculate' },
      assistant('done'),
    ])
  })

  it('is just the question and answer when no tool ran, and leaves a missing answer out', () => {
    expect(exchangeMessages('q', [], 'a')).toEqual([user('q'), assistant('a')])
    expect(exchangeMessages('q', [], '')).toEqual([user('q')])
  })
})

describe('trimHistory', () => {
  const exchange = (n: number, size: number): readonly ChatMessage[] => [
    user(`q${String(n)}`),
    assistant('a'.repeat(size)),
  ]

  it('keeps everything that fits', () => {
    const history = [...exchange(1, 10), ...exchange(2, 10)]
    expect(trimHistory(history, 1000)).toEqual(history)
  })

  it('drops the oldest whole exchanges first, never half of one', () => {
    const history = [...exchange(1, 100), ...exchange(2, 100), ...exchange(3, 100)]
    const trimmed = trimHistory(history, 250)
    expect(trimmed).toEqual([...exchange(2, 100), ...exchange(3, 100)])
  })

  it('keeps a tool exchange together with its question', () => {
    const tools: readonly ChatMessage[] = [
      user('q1'),
      { role: 'assistant', content: '', toolCalls: [{ id: 'c', name: 'x', arguments: {} }] },
      { role: 'tool', content: 'r'.repeat(200), toolCallId: 'c', name: 'x' },
      assistant('a1'),
    ]
    const trimmed = trimHistory([...tools, ...exchange(2, 10)], 100)
    expect(trimmed).toEqual(exchange(2, 10))
  })

  it('always keeps the newest exchange, even when it alone is over budget', () => {
    const history = [...exchange(1, 10), ...exchange(2, 500)]
    expect(trimHistory(history, 100)).toEqual(exchange(2, 500))
  })

  it('does not change the input', () => {
    const history = [...exchange(1, 100), ...exchange(2, 100)]
    const copy = structuredClone(history)
    trimHistory(history, 10)
    expect(history).toEqual(copy)
  })
})
