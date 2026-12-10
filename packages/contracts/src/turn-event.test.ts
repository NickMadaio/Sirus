import { describe, expect, expectTypeOf, it } from 'vitest'
import {
  TURN_EVENT_TYPES,
  TurnEventEnvelopeSchema,
  TurnEventSchema,
  forPersistence,
  type TurnEvent,
  type TurnEventOf,
  type TurnEventPayload,
} from './turn-event.js'

const envelope = { turnId: 'turn_1', seq: 0, ts: '2026-12-09T10:00:00.000Z' }

const plan = {
  steps: [{ id: 's1', title: 'Read the file', status: 'pending' }],
  risk: 'low',
  waitsForApproval: false,
}

/** One valid payload per event type. */
const payloads = {
  'turn.started': {
    mode: 'work',
    model: { provider: 'ollama', name: 'example:9b' },
    text: 'Summarise notes.txt',
    projectId: 'proj_1',
  },
  'plan.proposed': { plan },
  'plan.updated': { plan: { ...plan, steps: [{ ...plan.steps[0], status: 'running' }] } },
  'step.started': { stepId: 's1', title: 'Read the file' },
  'step.finished': { stepId: 's1', status: 'done', summary: '1 file read' },
  'tool.call': {
    callId: 'call_1',
    name: 'read',
    label: 'Read notes.txt',
    args: { path: 'notes.txt' },
    reason: 'need the notes',
    stepId: 's1',
  },
  'tool.result': {
    callId: 'call_1',
    status: 'ok',
    summary: '42 lines',
    untrusted: true,
    durationMs: 12,
  },
  'progress.note': { text: 'Reading notes.txt', stepId: 's1' },
  'answer.delta': { text: 'Hello', reset: true },
  question: { question: { id: 'q_1', prompt: 'Which notes?', freeText: true } },
  'question.answered': { answer: { questionId: 'q_1', text: 'notes.txt', source: 'user' } },
  'approval.request': {
    request: {
      id: 'appr_1',
      title: 'Delete notes.txt?',
      summary: 'Permission requested',
      items: [{ id: 'i1', label: 'notes.txt', risk: 'high' }],
    },
  },
  'approval.verdict': {
    verdict: { requestId: 'appr_1', decision: 'deny_all', itemVerdicts: [], source: 'user' },
  },
  'context.compacted': {
    numCtx: 16384,
    tokensBefore: 12000,
    tokensAfter: 4000,
    condensedToolOutputs: 3,
    turnsFrom: 1,
    turnsTo: 18,
  },
  'subtask.started': {
    subtaskId: 'turn_2',
    title: 'Deep comparison',
    model: { provider: 'ollama', name: 'big:27b' },
    stepId: 's1',
  },
  'subtask.finished': { subtaskId: 'turn_2', state: 'done', summary: 'Plan B wins' },
  artifact: { artifact: { id: 'a1', kind: 'file', title: 'summary.md', location: 'summary.md' } },
  'turn.state': { state: 'working' },
  final: {
    result: {
      summary: 'Done.',
      artifactIds: ['a1'],
      sources: [],
      assumptions: [],
      couldNotDo: [],
      ending: 'answered',
      stats: {
        steps: 1,
        toolCalls: 0,
        repairs: 0,
        promptTokens: 10,
        evalTokens: 5,
        durationMs: 120,
      },
    },
  },
  error: {
    error: { code: 'tool_failed', message: 'read failed', retryable: false },
    recoverable: true,
  },
} as const

describe('TurnEventEnvelopeSchema', () => {
  it('accepts an envelope with and without parentId', () => {
    expect(TurnEventEnvelopeSchema.parse(envelope)).toEqual(envelope)
    const child = { ...envelope, parentId: 'turn_0' }
    expect(TurnEventEnvelopeSchema.parse(child)).toEqual(child)
  })

  it.each([
    ['empty turnId', { turnId: '' }],
    ['negative seq', { seq: -1 }],
    ['fractional seq', { seq: 1.5 }],
    ['non-ISO ts', { ts: 'yesterday' }],
    ['empty parentId', { parentId: '' }],
  ])('rejects %s', (_label, patch) => {
    expect(TurnEventEnvelopeSchema.safeParse({ ...envelope, ...patch }).success).toBe(false)
  })
})

describe('turn.started userSkill', () => {
  const started = { ...envelope, type: 'turn.started', ...payloads['turn.started'] }

  it('is optional and bounded', () => {
    expect(TurnEventSchema.safeParse(started).success).toBe(true)
    expect(TurnEventSchema.parse({ ...started, userSkill: 'commit-message' })).toMatchObject({
      userSkill: 'commit-message',
    })
    expect(TurnEventSchema.safeParse({ ...started, userSkill: '' }).success).toBe(false)
    expect(TurnEventSchema.safeParse({ ...started, userSkill: 'x'.repeat(65) }).success).toBe(false)
  })
})

describe('TurnEventSchema', () => {
  it('rejects an empty answer.delta', () => {
    const event = { ...envelope, type: 'answer.delta', text: '' }
    expect(TurnEventSchema.safeParse(event).success).toBe(false)
  })

  it('has a sample payload for every event type', () => {
    expect(Object.keys(payloads).sort()).toEqual([...TURN_EVENT_TYPES].sort())
  })

  it.each(Object.entries(payloads))('accepts %s', (type, payload) => {
    const event = { ...envelope, type, ...payload }
    expect(TurnEventSchema.parse(event)).toEqual(event)
  })

  it.each(Object.entries(payloads))('rejects %s with an unknown key', (type, payload) => {
    expect(TurnEventSchema.safeParse({ ...envelope, type, ...payload, extra: 1 }).success).toBe(
      false,
    )
  })

  it.each(['turnId', 'seq', 'ts', 'type'] as const)('requires %s', (key) => {
    const event = { ...envelope, type: 'turn.state', state: 'working' }
    const rest = Object.fromEntries(Object.entries(event).filter(([name]) => name !== key))
    expect(TurnEventSchema.safeParse(rest).success).toBe(false)
  })

  it.each([
    ['an unknown type', { type: 'tool.started' }],
    ['a bad turn state', { type: 'turn.state', state: 'running' }],
    [
      'a non-terminal subtask end',
      { type: 'subtask.finished', subtaskId: 't', state: 'working', summary: '' },
    ],
    ['a pending step end', { type: 'step.finished', stepId: 's1', status: 'pending' }],
    [
      'a negative tool duration',
      { ...payloads['tool.result'], type: 'tool.result', durationMs: -1 },
    ],
  ])('rejects %s', (_label, patch) => {
    expect(TurnEventSchema.safeParse({ ...envelope, ...patch }).success).toBe(false)
  })
})

describe('turn event types', () => {
  it('narrows by type', () => {
    expectTypeOf<TurnEventOf<'final'>['result']['ending']>().toExtend<string>()
    expectTypeOf<TurnEventPayload>().not.toHaveProperty('seq')
    const event = TurnEventSchema.parse({ ...envelope, type: 'turn.state', state: 'done' })
    const narrowed: TurnEvent = event
    if (narrowed.type === 'turn.state') expect(narrowed.state).toBe('done')
  })
})

describe('forPersistence', () => {
  const card = {
    ...envelope,
    type: 'approval.request',
    request: {
      id: 'a1',
      title: 'Edit a note?',
      summary: 's',
      items: [{ id: 'i', label: 'update_note', risk: 'medium', diff: '+secret note text' }],
    },
  } as const

  it('removes diffs from an approval card and keeps the rest', () => {
    const saved = forPersistence(card)
    expect(JSON.stringify(saved)).not.toContain('secret note text')
    expect(saved).toMatchObject({ type: 'approval.request', request: { title: 'Edit a note?' } })
  })

  it('returns every other event unchanged', () => {
    const note = { ...envelope, type: 'progress.note', text: 'hi' } as TurnEvent
    expect(forPersistence(note)).toBe(note)
  })
})

describe('the routing note', () => {
  const note = { ...envelope, type: 'progress.note', text: 'Routed by tev1:0.8b' }

  it('may be marked as the routing line, and only with true', () => {
    expect(TurnEventSchema.safeParse({ ...note, routing: true }).success).toBe(true)
    expect(TurnEventSchema.safeParse({ ...note, routing: false }).success).toBe(false)
    expect(TurnEventSchema.safeParse(note).success).toBe(true)
  })
})

describe('the routing record and the model a note names', () => {
  const note = { ...envelope, type: 'progress.note', text: 'Routed by tev1' }
  const route = { by: 'decision', decider: 'tev1:0.8b', skill: 'research', model: 'm:9b' }

  it('carries who routed, to which skill and model, how sure, and why the rules decided', () => {
    const full = { ...route, role: 'standard', confidence: 0.82 }
    expect(TurnEventSchema.safeParse({ ...note, routing: true, route: full }).success).toBe(true)
    const rules = { by: 'rules', skill: 'chat', model: 'm:9b', reason: 'warming up' }
    expect(TurnEventSchema.safeParse({ ...note, routing: true, route: rules }).success).toBe(true)
    expect(TurnEventSchema.safeParse({ ...note, route: { ...route, by: 'nobody' } }).success).toBe(
      false,
    )
    expect(
      TurnEventSchema.safeParse({ ...note, route: { ...route, confidence: 1.5 } }).success,
    ).toBe(false)
  })

  it('may name the model that runs from here on', () => {
    const model = { provider: 'ollama', name: 'm:9b' }
    expect(TurnEventSchema.safeParse({ ...note, model }).success).toBe(true)
    expect(TurnEventSchema.safeParse({ ...note, model: { name: 'm:9b' } }).success).toBe(false)
  })
})
