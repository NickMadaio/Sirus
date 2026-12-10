import { describe, expect, it } from 'vitest'
import { DecisionResponseSchema } from './schemas.js'

describe('DecisionResponseSchema', () => {
  const wrap = (answer: unknown) => ({ model: 'm', answers: { q: answer } })
  it('clamps a probability that rounding pushed just outside 0..1', () => {
    const parsed = DecisionResponseSchema.parse(
      wrap({ type: 'choice', choice: 'a', probabilities: { a: 1.004, b: -0.003 }, confidence: 1 }),
    )
    expect(parsed.answers.q).toMatchObject({ probabilities: { a: 1, b: 0 } })
    expect(DecisionResponseSchema.parse(wrap({ type: 'noul', noul: 1.009 })).answers.q).toEqual({
      type: 'noul',
      noul: 1,
    })
  })
  it('still refuses a probability far outside', () => {
    expect(DecisionResponseSchema.safeParse(wrap({ type: 'noul', noul: 1.5 })).success).toBe(false)
  })
  it('caps a score at 9', () => {
    const score = (value: number) =>
      DecisionResponseSchema.safeParse(
        wrap({ type: 'score', score: value, probabilities: {}, confidence: 0.5 }),
      ).success
    expect(score(9)).toBe(true)
    expect(score(10)).toBe(false)
  })
})
