import { describe, expect, it } from 'vitest'
import { TURN_COMMAND_TYPES, TurnCommandSchema } from './turn-command.js'

const base = { turnId: 'turn_1', ts: '2026-12-09T10:00:00.000Z' }

const commands = {
  message: { text: 'skip the pricing part' },
  answer: { answer: { questionId: 'q_1', choiceId: 'c1', source: 'user' } },
  'approval.decision': {
    verdict: { requestId: 'appr_1', decision: 'approve_all', itemVerdicts: [], source: 'user' },
  },
  'plan.edit': { instruction: 'drop step 3' },
  pause: {},
  resume: {},
  cancel: { reason: 'changed my mind' },
  'takeover.begin': {},
  'takeover.end': {},
} as const

describe('TurnCommandSchema', () => {
  it('covers every inbound command', () => {
    expect(Object.keys(commands).sort()).toEqual([...TURN_COMMAND_TYPES].sort())
  })

  it.each(Object.entries(commands))('accepts %s', (type, payload) => {
    const command = { ...base, type, ...payload }
    expect(TurnCommandSchema.parse(command)).toEqual(command)
  })

  it('accepts a plan edit with reordered steps', () => {
    const command = {
      ...base,
      type: 'plan.edit',
      steps: [{ id: 's2', title: 'Compare', status: 'pending' }],
    }
    expect(TurnCommandSchema.parse(command)).toEqual(command)
  })

  it.each([
    ['an empty plan edit', { type: 'plan.edit' }],
    ['an empty message', { type: 'message', text: '' }],
    ['an unknown command', { type: 'restart' }],
    ['an unknown key', { type: 'pause', now: true }],
  ])('rejects %s', (_label, patch) => {
    expect(TurnCommandSchema.safeParse({ ...base, ...patch }).success).toBe(false)
  })
})
