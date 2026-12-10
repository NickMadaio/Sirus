import { describe, expect, it } from 'vitest'
import { CLARIFY_MIN_YES, QUESTION_GATES, clarifies, rankChoice, settledChoice } from './gates.js'
import type { DecisionAnswer } from './schemas.js'

const choice = (probabilities: Record<string, number>, pick?: string): DecisionAnswer => ({
  type: 'choice',
  choice: pick ?? Object.keys(probabilities)[0] ?? '',
  probabilities,
  // The entropy figure is deliberately high: it must play no part.
  confidence: 0.99,
})

describe('settledChoice', () => {
  const gate = QUESTION_GATES.skill
  it('settles on a probable, clear lead', () => {
    expect(settledChoice(choice({ a: 0.7, b: 0.2, c: 0.1 }), gate)?.choice).toBe('a')
  })
  it('does not settle below the probability floor', () => {
    expect(settledChoice(choice({ a: 0.45, b: 0.3, c: 0.25 }), gate)).toBeUndefined()
  })
  it('does not settle when the lead over the second is thin', () => {
    expect(settledChoice(choice({ a: 0.52, b: 0.48 }), gate)).toBeUndefined()
  })
  it('ignores the entropy confidence', () => {
    const answer = { ...choice({ a: 0.4, b: 0.35, c: 0.25 }), confidence: 1 }
    expect(settledChoice(answer, gate)).toBeUndefined()
  })
  it('is undefined for another kind of answer', () => {
    expect(settledChoice({ type: 'noul', noul: 0.9 }, gate)).toBeUndefined()
  })
})

describe('rankChoice', () => {
  it('reports the lead over the second option', () => {
    const ranked = rankChoice(choice({ a: 0.2, b: 0.6, c: 0.2 }, 'b'))
    expect(ranked?.choice).toBe('b')
    expect(ranked?.margin).toBeCloseTo(0.4)
  })
})

describe('clarifies', () => {
  it('asks only when P(yes) reaches the bar', () => {
    expect(clarifies({ type: 'noul', noul: CLARIFY_MIN_YES })).toBe(true)
    expect(clarifies({ type: 'noul', noul: 0.64 })).toBe(false)
    expect(clarifies(undefined)).toBe(false)
  })
})
