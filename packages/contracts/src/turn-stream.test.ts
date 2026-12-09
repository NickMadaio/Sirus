import { describe, expect, it } from 'vitest'
import { createFixedClock } from './clock.js'
import { createEventSequencer } from './turn-event-sequencer.js'
import type { TurnEvent, TurnEventPayload } from './turn-event.js'
import { checkTurnStream } from './turn-stream.js'

const started: TurnEventPayload = {
  type: 'turn.started',
  mode: 'chat',
  model: { provider: 'ollama', name: 'example:9b' },
  text: 'hi',
}
const final: TurnEventPayload = {
  type: 'final',
  result: {
    summary: 'Hello.',
    artifactIds: [],
    sources: [],
    assumptions: [],
    couldNotDo: [],
    ending: 'answered',
    stats: { steps: 1, toolCalls: 0, repairs: 0, promptTokens: 10, evalTokens: 5, durationMs: 120 },
  },
}
const done: TurnEventPayload = { type: 'turn.state', state: 'done' }
const call: TurnEventPayload = {
  type: 'tool.call',
  callId: 'call_1',
  name: 'read',
  label: 'Read a.txt',
  args: { path: 'a.txt' },
}
const result: TurnEventPayload = {
  type: 'tool.result',
  callId: 'call_1',
  status: 'ok',
  summary: '3 lines',
  untrusted: true,
  durationMs: 4,
}

function stream(...payloads: readonly TurnEventPayload[]): readonly TurnEvent[] {
  const stamp = createEventSequencer({ turnId: 'turn_1', clock: createFixedClock(0, 1) })
  return payloads.map(stamp)
}

describe('checkTurnStream', () => {
  it('accepts a well-formed turn', () => {
    expect(checkTurnStream(stream(started, call, result, final, done))).toEqual([])
  })

  it('accepts step and plan events in order', () => {
    const events = stream(
      started,
      { type: 'step.started', stepId: 's1', title: 'Read' },
      { type: 'step.finished', stepId: 's1', status: 'done' },
      final,
      done,
    )
    expect(checkTurnStream(events)).toEqual([])
  })

  it('reports an empty stream', () => {
    expect(checkTurnStream([])).toEqual(['stream is empty'])
  })

  it.each<[string, readonly TurnEventPayload[], RegExp]>([
    ['a missing turn.started', [final, done], /first event must be turn.started/],
    ['a missing final', [started, done], /exactly one final, got 0/],
    ['two finals', [started, final, final, done], /exactly one final, got 2/],
    ['a non-terminal ending', [started, final], /last event must be a terminal turn.state/],
    ['events after the terminal state', [started, final, done, done], /after the terminal/],
    [
      'a result without a call',
      [started, result, final, done],
      /tool.result call_1 has no tool.call/,
    ],
    [
      'two results for one call',
      [started, call, result, result, final, done],
      /more than one result/,
    ],
    [
      'a step finished before it started',
      [started, { type: 'step.finished', stepId: 's9', status: 'done' }, final, done],
      /step s9 finished before it started/,
    ],
    [
      'a call that never got a result',
      [started, call, final, done],
      /tool.call call_1 has no tool.result/,
    ],
    [
      'a step that never finished',
      [started, { type: 'step.started', stepId: 's1', title: 'Read' }, final, done],
      /step s1 started but never finished/,
    ],
    [
      'a step finished twice',
      [
        started,
        { type: 'step.started', stepId: 's1', title: 'Read' },
        { type: 'step.finished', stepId: 's1', status: 'done' },
        { type: 'step.finished', stepId: 's1', status: 'failed' },
        final,
        done,
      ],
      /step s1 finished more than once/,
    ],
  ])('reports %s', (_label, payloads, problem) => {
    expect(checkTurnStream(stream(...payloads)).join('\n')).toMatch(problem)
  })

  it('reports gaps, foreign turn ids and time going backwards', () => {
    const broken = stream(started, final, done).map((event, index): TurnEvent => {
      if (index === 1) return { ...event, seq: 5 }
      if (index === 2) return { ...event, turnId: 'turn_9', ts: '1969-12-31T23:59:59.000Z' }
      return event
    })
    const problems = checkTurnStream(broken).join('\n')
    expect(problems).toMatch(/seq 5 at index 1/)
    expect(problems).toMatch(/turnId turn_9/)
    expect(problems).toMatch(/ts goes backwards at index 2/)
  })
})
