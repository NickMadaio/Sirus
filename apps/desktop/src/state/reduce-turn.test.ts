import { TURN_EVENT_TYPES } from '@sirus/contracts'
import { describe, expect, it } from 'vitest'
import { APPROVAL, QUESTION, fullTurn, stamp, MODEL } from '../testing/events.js'
import { reduceTurn, replayTurn } from './reduce-turn.js'
import { isRunning, isTerminal } from './turn-view.js'

describe('reduceTurn', () => {
  it('the full turn exercises every event type but the three covered below', () => {
    const types = new Set<string>(fullTurn().map((event) => event.type))
    const rest = TURN_EVENT_TYPES.filter((type) => !types.has(type))
    expect(rest.sort()).toEqual(['answer.delta', 'context.compacted', 'error', 'plan.updated'])
  })

  it('ignores events before turn.started and for other turns', () => {
    const [, state] = fullTurn()
    expect(state && reduceTurn(null, state)).toBeNull()
    const view = replayTurn(fullTurn().slice(0, 2))
    const other = stamp('turn_other', [{ type: 'progress.note', text: 'x' }])[0]
    expect(view && other && reduceTurn(view, other)).toBe(view)
  })

  it('builds the draft from answer.delta, starting over on reset', () => {
    const deltas = stamp('turn_1', [
      { type: 'turn.started', mode: 'chat', model: MODEL, text: 'hi' },
      { type: 'answer.delta', text: 'Hel', reset: true },
      { type: 'answer.delta', text: 'lo' },
    ])
    expect(replayTurn(deltas)?.draft).toBe('Hello')
    const again = stamp('turn_1', [
      { type: 'turn.started', mode: 'chat', model: MODEL, text: 'hi' },
      { type: 'answer.delta', text: 'old', reset: true },
      { type: 'answer.delta', text: 'new', reset: true },
    ])
    expect(replayTurn(again)?.draft).toBe('new')
  })

  it('clears the draft when a tool is called and when the final answer arrives', () => {
    const base = [
      { type: 'turn.started', mode: 'work', model: MODEL, text: 'hi' },
      { type: 'answer.delta', text: 'Let me look', reset: true },
    ] as const
    const called = stamp('turn_1', [
      ...base,
      { type: 'tool.call', callId: 'c1', name: 'read_file', label: 'Reading a.md', args: {} },
    ])
    expect(replayTurn(called)?.draft).toBe('')
    const answered = stamp('turn_1', [
      ...base,
      { type: 'answer.delta', text: ' ok' },
      {
        type: 'final',
        result: {
          summary: 'Done.',
          artifactIds: [],
          sources: [],
          assumptions: [],
          couldNotDo: [],
          ending: 'answered',
          stats: {
            steps: 1,
            toolCalls: 0,
            repairs: 0,
            promptTokens: 1,
            evalTokens: 1,
            durationMs: 1,
          },
        },
      },
    ])
    expect(replayTurn(answered)).toMatchObject({ draft: '', answer: 'Done.' })
  })

  it('clears the draft on an error and when the turn ends without an answer', () => {
    const base = [
      { type: 'turn.started', mode: 'chat', model: MODEL, text: 'hi' },
      { type: 'answer.delta', text: 'half an', reset: true },
    ] as const
    const failed = stamp('turn_1', [
      ...base,
      {
        type: 'error',
        error: { code: 'tool_failed', message: 'x', retryable: false },
        recoverable: false,
      },
    ])
    expect(replayTurn(failed)?.draft).toBe('')
    for (const state of ['cancelled', 'failed', 'done'] as const) {
      const ended = stamp('turn_1', [...base, { type: 'turn.state', state }])
      expect(replayTurn(ended)?.draft).toBe('')
    }
    const paused = stamp('turn_1', [...base, { type: 'turn.state', state: 'waiting_input' }])
    expect(replayTurn(paused)?.draft).toBe('half an')
  })

  it('applies live words that share the last saved seq, and ignores ones from before it', () => {
    const [started, working] = stamp('turn_1', [
      { type: 'turn.started', mode: 'chat', model: MODEL, text: 'hi' },
      { type: 'turn.state', state: 'working' },
    ])
    const open = reduceTurn(reduceTurn(null, started as never), working as never)
    const live = { ...working, type: 'answer.delta', text: 'Hi', reset: true } as never
    expect(open && reduceTurn(open, live)?.draft).toBe('Hi')
    const old = { ...started, type: 'answer.delta', text: 'late' } as never
    expect(open && reduceTurn(open, old)).toBe(open)
  })

  it('shows a compaction as a note in the timeline', () => {
    const open = replayTurn(fullTurn().slice(0, 1))
    const [event] = stamp('turn_1', [
      {
        type: 'context.compacted',
        numCtx: 4096,
        tokensBefore: 2868,
        tokensAfter: 817,
        condensedToolOutputs: 0,
        turnsFrom: 1,
        turnsTo: 54,
      },
    ])
    const view = open && event && reduceTurn(open, { ...event, seq: 1 })
    expect(view?.timeline.at(-1)).toMatchObject({
      kind: 'note',
      text: 'Context compacted to fit the model (2868 → 817 tokens).',
    })
  })

  it('keeps the skill a turn followed, from turn.started, so a reload shows it too', () => {
    const [started] = fullTurn()
    if (started?.type !== 'turn.started') throw new Error('expected turn.started first')
    const view = replayTurn([{ ...started, userSkill: 'commit-message' }])
    expect(view?.userSkill).toBe('commit-message')
    expect(replayTurn(fullTurn().slice(0, 1))?.userSkill).toBeUndefined()
  })

  it('opens a turn from turn.started', () => {
    const view = replayTurn(fullTurn().slice(0, 1))
    expect(view).toMatchObject({
      turnId: 'turn_1',
      prompt: 'Do the thing',
      mode: 'work',
      model: 'qwen3:32b',
      state: 'working',
      plan: null,
      pending: null,
      answer: null,
    })
  })

  it('tracks the plan and step statuses', () => {
    const events = fullTurn()
    const upto = (type: string, nth = 0) =>
      events.findIndex(
        (e, i) =>
          e.type === type && events.slice(0, i).filter((x) => x.type === type).length === nth,
      ) + 1
    expect(
      replayTurn(events.slice(0, upto('plan.proposed')))?.plan?.steps.map((s) => s.status),
    ).toEqual(['pending', 'pending'])
    const running = replayTurn(events.slice(0, upto('step.started')))
    expect(running?.activeStepId).toBe('s1')
    expect(running?.plan?.steps[0]?.status).toBe('running')
    const finished = replayTurn(events.slice(0, upto('step.finished')))
    expect(finished?.activeStepId).toBeNull()
    expect(finished?.plan?.steps[0]?.status).toBe('done')
  })

  it('plan.updated replaces the whole list', () => {
    const events = fullTurn().slice(0, 3)
    events.push({
      ...events[2],
      seq: 3,
      type: 'plan.updated',
      plan: {
        risk: 'low',
        waitsForApproval: false,
        steps: [{ id: 'z', title: 'Only', status: 'running' }],
      },
    } as never)
    expect(replayTurn(events)?.plan?.steps.map((s) => s.id)).toEqual(['z'])
  })

  it('builds tool cards, closes them in place, and keeps the timeline order', () => {
    const view = replayTurn(fullTurn())
    const kinds = view?.timeline.map((item) => item.kind)
    expect(kinds).toEqual(['note', 'tool', 'tool', 'subtask', 'artifact'])
    const [, ok, bad] = view?.timeline ?? []
    expect(ok).toMatchObject({
      status: 'ok',
      summary: '3 results',
      durationMs: 900,
      untrusted: true,
      reason: 'why',
      stepId: 's1',
    })
    expect(bad).toMatchObject({ status: 'error', errorMessage: 'It broke' })
    expect(view?.timeline[3]).toMatchObject({ kind: 'subtask', state: 'done', summary: 'checked' })
  })

  it('shows and clears the pending ask', () => {
    const events = fullTurn()
    const at = (type: string) => events.findIndex((e) => e.type === type) + 1
    expect(replayTurn(events.slice(0, at('question')))?.pending).toEqual({
      kind: 'question',
      question: QUESTION,
    })
    expect(replayTurn(events.slice(0, at('question.answered')))?.pending).toBeNull()
    expect(replayTurn(events.slice(0, at('approval.request')))?.pending).toEqual({
      kind: 'approval',
      request: APPROVAL,
    })
    expect(replayTurn(events.slice(0, at('approval.verdict')))?.pending).toBeNull()
  })

  it('does not clear an ask for a different id', () => {
    const events = stamp('t', [
      { type: 'turn.started', mode: 'chat', model: MODEL, text: 'q' },
      { type: 'approval.request', request: APPROVAL },
      { type: 'question.answered', answer: { questionId: 'other', text: 'x', source: 'user' } },
      {
        type: 'approval.verdict',
        verdict: {
          requestId: 'other',
          decision: 'deny_all',
          itemVerdicts: [{ itemId: 'i1', approved: false }],
          source: 'user',
        },
      },
    ])
    expect(replayTurn(events)?.pending?.kind).toBe('approval')
    const asked = stamp('t', [
      { type: 'turn.started', mode: 'chat', model: MODEL, text: 'q' },
      { type: 'question', question: QUESTION },
      { type: 'question.answered', answer: { questionId: 'other', text: 'x', source: 'user' } },
    ])
    expect(replayTurn(asked)?.pending?.kind).toBe('question')
  })

  it('records the final result and the terminal state', () => {
    const view = replayTurn(fullTurn())
    expect(view).toMatchObject({
      answer: 'All **done** [1]',
      ending: 'answered',
      state: 'done',
      assumptions: ['A'],
      couldNotDo: ['B'],
    })
    expect(view?.sources).toHaveLength(1)
    expect(view?.stats?.toolCalls).toBe(1)
    expect(view && isTerminal(view)).toBe(true)
    expect(view && isRunning(view)).toBe(false)
  })

  it('records an error and clears a pending ask when the turn ends', () => {
    const events = stamp('t', [
      { type: 'turn.started', mode: 'chat', model: MODEL, text: 'q' },
      { type: 'approval.request', request: APPROVAL },
      {
        type: 'error',
        error: { code: 'timeout', message: 'Too slow', retryable: true },
        recoverable: false,
      },
      { type: 'turn.state', state: 'failed' },
    ])
    const view = replayTurn(events)
    expect(view?.error).toEqual({ code: 'timeout', message: 'Too slow', recoverable: false })
    expect(view?.pending).toBeNull()
    expect(view?.state).toBe('failed')
  })

  it('replaying the same events always rebuilds the same view', () => {
    const events = fullTurn()
    expect(replayTurn(events)).toEqual(replayTurn(events))
    const live = events.reduce<ReturnType<typeof replayTurn>>(
      (state, event) => reduceTurn(state, event),
      null,
    )
    expect(live).toEqual(replayTurn(events))
  })

  it('is idempotent: replayed duplicates change nothing', () => {
    const events = fullTurn()
    const once = replayTurn(events)
    const twice = replayTurn([...events, ...events.slice(5, 12)])
    expect(twice).toEqual(once)
  })

  it('never mutates the previous view', () => {
    const events = fullTurn()
    const before = replayTurn(events.slice(0, 6))
    const snapshot = structuredClone(before)
    replayTurn(events)
    expect(before).toEqual(snapshot)
    const next = before && reduceTurn(before, events[6] as never)
    expect(next).not.toBe(before)
  })

  it('ignores tool results and subtask finishes with no matching card', () => {
    const events = stamp('t', [
      { type: 'turn.started', mode: 'chat', model: MODEL, text: 'q' },
      {
        type: 'tool.result',
        callId: 'ghost',
        status: 'ok',
        summary: 'x',
        untrusted: false,
        durationMs: 1,
      },
      { type: 'subtask.finished', subtaskId: 'ghost', state: 'failed', summary: 'x' },
      { type: 'step.started', stepId: 'nope', title: 'No plan' },
    ])
    expect(replayTurn(events)?.timeline).toEqual([])
  })
})
