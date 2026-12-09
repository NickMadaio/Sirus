import { describe, expect, it } from 'vitest'
import {
  DEFAULT_ASK_BUDGET,
  LOOP_LIMITS,
  TurnInputSchema,
  resolveTurnOptions,
} from './turn-input.js'
import { sampleProfile } from './testing.js'

const input = {
  turnId: 'turn_1',
  mode: 'work',
  cwd: '/work/project',
  model: { provider: 'ollama', name: 'example:9b' },
  history: [
    { role: 'user', content: 'earlier' },
    { role: 'assistant', content: 'ok' },
  ],
  text: 'Summarise notes.txt',
} as const

describe('TurnInputSchema', () => {
  it('accepts a minimal turn', () => {
    expect(TurnInputSchema.parse(input)).toEqual(input)
  })

  it('accepts options and sub-turn fields', () => {
    const full = {
      ...input,
      parentId: 'turn_0',
      projectId: 'proj_1',
      options: { callMode: 'json', stepCap: 10, askBudget: 0, numCtx: 65536 },
    }
    expect(TurnInputSchema.parse(full)).toEqual(full)
  })

  it.each([
    ['empty text', { text: '' }],
    ['empty cwd', { cwd: '' }],
    ['zero stepCap', { options: { stepCap: 0 } }],
    ['negative askBudget', { options: { askBudget: -1 } }],
    ['unknown option', { options: { turbo: true } }],
  ])('rejects %s', (_label, patch) => {
    expect(TurnInputSchema.safeParse({ ...input, ...patch }).success).toBe(false)
  })
})

describe('resolveTurnOptions', () => {
  it('fills defaults from the profile and its tier', () => {
    const profile = sampleProfile({ callMode: 'json', tier: 'small', recommendedNumCtx: 16384 })
    expect(resolveTurnOptions(TurnInputSchema.parse(input), profile)).toEqual({
      callMode: 'json',
      stepCap: 15,
      askBudget: DEFAULT_ASK_BUDGET,
      numCtx: 32768,
    })
  })

  it('keeps the profile context when it is above the agent minimum', () => {
    const profile = sampleProfile({ recommendedNumCtx: 65536 })
    expect(resolveTurnOptions(TurnInputSchema.parse(input), profile).numCtx).toBe(65536)
  })

  it('lets explicit options win', () => {
    const options = { callMode: 'text', stepCap: 3, askBudget: 0, numCtx: 8192 } as const
    const resolved = resolveTurnOptions(
      { ...TurnInputSchema.parse(input), options },
      sampleProfile(),
    )
    expect(resolved).toEqual(options)
  })

  it('passes a keepAlive through, and leaves it out otherwise', () => {
    const withKeep = { ...TurnInputSchema.parse(input), options: { keepAlive: 90 } }
    expect(resolveTurnOptions(withKeep, sampleProfile()).keepAlive).toBe(90)
    expect('keepAlive' in resolveTurnOptions(TurnInputSchema.parse(input), sampleProfile())).toBe(
      false,
    )
  })

  it.each([0, -2, 1.5])('rejects a keepAlive of %s', (keepAlive) => {
    expect(TurnInputSchema.safeParse({ ...input, options: { keepAlive } }).success).toBe(false)
  })

  it('is frozen', () => {
    expect(Object.isFrozen(resolveTurnOptions(TurnInputSchema.parse(input), sampleProfile()))).toBe(
      true,
    )
  })
})

describe('LOOP_LIMITS', () => {
  it('records the guard thresholds', () => {
    expect(LOOP_LIMITS).toEqual({
      askBudget: 3,
      identicalCallWarnAt: 2,
      identicalCallStopAt: 3,
      validationRetries: 2,
    })
    expect(Object.isFrozen(LOOP_LIMITS)).toBe(true)
  })
})
