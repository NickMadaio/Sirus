import { describe, expect, it } from 'vitest'
import { TaskRecordSchema } from './task-record.js'

const record = {
  taskId: 'task_1',
  turnId: 'turn_1',
  state: 'working',
  statusMessage: 'step 1/10: refactor',
  progress: { done: 1, total: 10 },
  lastSeq: 7,
  createdAt: '2026-12-09T10:00:00.000Z',
  updatedAt: '2026-12-09T10:00:05.000Z',
}

const approval = {
  kind: 'approval',
  request: {
    id: 'appr_1',
    title: 'Approve 3 items?',
    summary: 'Permission requested',
    items: [{ id: 'i1', label: 'Write report.md', risk: 'low' }],
  },
}

const result = {
  summary: 'applied 2 of 3',
  artifactIds: [],
  sources: [],
  assumptions: [],
  couldNotDo: ['item 2 was denied'],
  ending: 'answered',
  stats: { steps: 1, toolCalls: 0, repairs: 0, promptTokens: 10, evalTokens: 5, durationMs: 120 },
}

describe('TaskRecordSchema', () => {
  it.each([
    ['working', record],
    ['waiting on approval', { ...record, state: 'waiting_approval', pending: approval }],
    ['done', { ...record, state: 'done', result }],
    [
      'failed',
      { ...record, state: 'failed', error: { code: 'timeout', message: 't', retryable: true } },
    ],
    ['cancelled', { ...record, state: 'cancelled', statusMessage: 'cancelled by client' }],
  ])('accepts a %s task', (_label, value) => {
    expect(TaskRecordSchema.parse(value)).toEqual(value)
  })

  it.each([
    ['waiting_approval without a pending approval', { state: 'waiting_approval' }],
    ['waiting_input with a pending approval', { state: 'waiting_input', pending: approval }],
    ['done without a result', { state: 'done' }],
    ['failed without an error', { state: 'failed' }],
    ['a terminal task still pending', { state: 'cancelled', pending: approval }],
    ['progress beyond its total', { progress: { done: 11, total: 10 } }],
    ['lastSeq below -1', { lastSeq: -2 }],
  ])('rejects %s', (_label, patch) => {
    expect(TaskRecordSchema.safeParse({ ...record, ...patch }).success).toBe(false)
  })
})
