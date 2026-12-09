import { describe, expect, it } from 'vitest'
import { TURN_ENDINGS, TurnResultSchema } from './turn-result.js'

const result = {
  summary: 'Compared three plans. The middle one fits best.',
  artifactIds: ['a1'],
  sources: [{ n: 1, title: 'Pricing', location: 'https://example.com/p', kind: 'web' }],
  assumptions: ['Monthly billing'],
  couldNotDo: [],
  ending: 'answered',
  stats: { steps: 1, toolCalls: 0, repairs: 0, promptTokens: 10, evalTokens: 5, durationMs: 120 },
}

describe('TurnResultSchema', () => {
  it('accepts the five-part result', () => {
    expect(TurnResultSchema.parse(result)).toEqual(result)
  })

  it('lists every honest ending', () => {
    expect(TURN_ENDINGS).toEqual([
      'answered',
      'step_cap',
      'loop_detected',
      'denied',
      'failed',
      'cancelled',
    ])
  })

  it.each([
    ['unknown ending', { ending: 'gave_up' }],
    ['sources out of order', { sources: [{ ...result.sources[0], n: 2 }] }],
    ['missing couldNotDo', { couldNotDo: undefined }],
    ['missing stats', { stats: undefined }],
    ['negative duration', { stats: { ...result.stats, durationMs: -1 } }],
  ])('rejects %s', (_label, patch) => {
    expect(TurnResultSchema.safeParse({ ...result, ...patch }).success).toBe(false)
  })
})
