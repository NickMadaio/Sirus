import type { TurnEvent, TurnEventPayload } from '@sirus/contracts'

const T0 = Date.parse('2026-12-09T10:00:00.000Z')

/** Stamp payloads with an envelope: seq counts up, ts advances one second per event. */
export function stamp(
  turnId: string,
  payloads: readonly TurnEventPayload[],
  parentId?: string,
): TurnEvent[] {
  return payloads.map((payload, seq) => ({
    turnId,
    seq,
    ts: new Date(T0 + seq * 1000).toISOString(),
    ...(parentId === undefined ? {} : { parentId }),
    ...payload,
  }))
}

export const MODEL = { provider: 'ollama', name: 'qwen3:32b' } as const

export const STATS = {
  steps: 2,
  toolCalls: 1,
  repairs: 0,
  promptTokens: 1500,
  evalTokens: 500,
  durationMs: 12_000,
} as const

export const APPROVAL = {
  id: 'ask_1',
  title: 'Save notes',
  summary: 'Write two files.',
  items: [
    { id: 'i1', label: 'Write a.md', detail: 'New file', risk: 'low' },
    { id: 'i2', label: 'Write b.md', risk: 'medium' },
  ],
} as const

export const QUESTION = {
  id: 'q_1',
  prompt: 'Which format?',
  choices: [
    { id: 'md', label: 'Markdown', detail: 'Plain text' },
    { id: 'pdf', label: 'PDF' },
  ],
  freeText: true,
  defaultChoiceId: 'md',
} as const

/** One of every event type, in a legal order. */
export function fullTurn(turnId = 'turn_1'): TurnEvent[] {
  return stamp(turnId, [
    { type: 'turn.started', mode: 'work', model: MODEL, text: 'Do the thing', projectId: 'p1' },
    { type: 'turn.state', state: 'working' },
    {
      type: 'plan.proposed',
      plan: {
        risk: 'low',
        waitsForApproval: false,
        steps: [
          { id: 's1', title: 'First', status: 'pending' },
          { id: 's2', title: 'Second', status: 'pending', note: 'assumed' },
        ],
      },
    },
    { type: 'step.started', stepId: 's1', title: 'First' },
    { type: 'progress.note', text: 'Looking around', stepId: 's1' },
    {
      type: 'tool.call',
      callId: 'c1',
      name: 'web_search',
      label: 'Search',
      args: { q: 'x' },
      reason: 'why',
      stepId: 's1',
    },
    {
      type: 'tool.result',
      callId: 'c1',
      status: 'ok',
      summary: '3 results',
      untrusted: true,
      durationMs: 900,
    },
    { type: 'tool.call', callId: 'c2', name: 'read_file', label: 'Read', args: {} },
    {
      type: 'tool.result',
      callId: 'c2',
      status: 'error',
      summary: 'nope',
      untrusted: false,
      durationMs: 5,
      error: { code: 'tool_failed', message: 'It broke' },
    },
    { type: 'step.finished', stepId: 's1', status: 'done', summary: 'ok' },
    { type: 'subtask.started', subtaskId: 'sub1', title: 'Check', model: MODEL, stepId: 's2' },
    { type: 'subtask.finished', subtaskId: 'sub1', state: 'done', summary: 'checked' },
    { type: 'step.started', stepId: 's2', title: 'Second' },
    { type: 'question', question: QUESTION },
    { type: 'question.answered', answer: { questionId: 'q_1', choiceId: 'md', source: 'user' } },
    { type: 'turn.state', state: 'waiting_approval' },
    { type: 'approval.request', request: APPROVAL },
    {
      type: 'approval.verdict',
      verdict: {
        requestId: 'ask_1',
        decision: 'approve_all',
        itemVerdicts: [
          { itemId: 'i1', approved: true },
          { itemId: 'i2', approved: true },
        ],
        source: 'user',
      },
    },
    { type: 'turn.state', state: 'working' },
    { type: 'artifact', artifact: { id: 'a1', kind: 'file', title: 'a.md', location: 'a.md' } },
    { type: 'step.finished', stepId: 's2', status: 'done' },
    {
      type: 'final',
      result: {
        summary: 'All **done** [1]',
        artifactIds: ['a1'],
        sources: [{ n: 1, title: 'Doc', location: 'https://example.org/doc', kind: 'web' }],
        assumptions: ['A'],
        couldNotDo: ['B'],
        ending: 'answered',
        stats: STATS,
      },
    },
    { type: 'turn.state', state: 'done' },
  ])
}
