import { describe, expect, it } from 'vitest'
import type { DecisionBackend } from './backend.js'
import { askDecision, confidenceOf } from './ask.js'
import type { DecisionQuestion, DecisionRequest, DecisionResponse } from './schemas.js'

const questions: Record<string, DecisionQuestion> = {
  skill: { type: 'choice', instructions: 'Which?', criteria: { a: 'first', b: 'second' } },
  clarify: { type: 'score', instructions: 'Clear?', criteria: ['yes', 'no'] },
}

function respond(request: DecisionRequest, favour: 'a' | 'b'): DecisionResponse {
  const answers = Object.fromEntries(
    Object.entries(request.questions).map(([name, question]) => [
      name,
      question.type === 'choice'
        ? {
            type: 'choice' as const,
            choice: favour,
            probabilities: { a: favour === 'a' ? 0.7 : 0.3, b: favour === 'a' ? 0.3 : 0.7 },
            confidence: 0.1,
          }
        : {
            type: 'score' as const,
            score: 0.2,
            probabilities: { '0': 0.8, '1': 0.2 },
            confidence: 0.4,
          },
    ]),
  )
  return { model: request.model, answers }
}

function recorder(favour: 'a' | 'b') {
  const seen: DecisionRequest[] = []
  const backend: DecisionBackend = {
    id: 'fake',
    decide: (request) => {
      seen.push(request)
      return Promise.resolve(respond(request, favour))
    },
  }
  return { seen, backend }
}

describe('askDecision', () => {
  it('asks twice with reversed options and averages the choice', async () => {
    const { seen, backend } = recorder('a')
    const result = await askDecision({ backend, model: 'm', state: 's', questions })
    expect(seen).toHaveLength(2)
    expect(Object.keys((seen[1]?.questions.skill as { criteria: object }).criteria)).toEqual([
      'b',
      'a',
    ])
    expect(Object.keys(seen[1]?.questions ?? {})).toEqual(['skill'])
    const skill = result.answers.skill
    expect(skill?.type === 'choice' && skill.probabilities.a).toBeCloseTo(0.7)
    expect(result.answers.clarify?.type).toBe('score')
  })

  it('asks once when shuffling is off or there is no choice question', async () => {
    const off = recorder('a')
    await askDecision({ backend: off.backend, model: 'm', state: 's', questions, shuffle: false })
    expect(off.seen).toHaveLength(1)
    const none = recorder('a')
    await askDecision({
      backend: none.backend,
      model: 'm',
      state: 's',
      questions: { clarify: { type: 'noul', instructions: 'Clear?' } },
    })
    expect(none.seen).toHaveLength(1)
  })

  it('keeps the first answer when the second call fails', async () => {
    let calls = 0
    const backend: DecisionBackend = {
      id: 'flaky',
      decide: (request) => {
        calls += 1
        return calls === 1
          ? Promise.resolve(respond(request, 'b'))
          : Promise.reject(new Error('down'))
      },
    }
    const result = await askDecision({ backend, model: 'm', state: 's', questions })
    const skill = result.answers.skill
    expect(skill?.type === 'choice' && skill.choice).toBe('b')
  })

  it('passes keep_alive and propagates a failing first call', async () => {
    const { seen, backend } = recorder('a')
    await askDecision({ backend, model: 'm', state: 's', questions, keepAlive: '5m' })
    expect(seen[0]?.keep_alive).toBe('5m')
    const broken: DecisionBackend = { id: 'x', decide: () => Promise.reject(new Error('no')) }
    await expect(
      askDecision({ backend: broken, model: 'm', state: 's', questions }),
    ).rejects.toThrow()
  })
})

describe('confidenceOf', () => {
  it('is 1 for a sure answer and 0 for an even one', () => {
    expect(confidenceOf({ a: 1, b: 0 })).toBe(1)
    expect(confidenceOf({ a: 0.5, b: 0.5 })).toBeCloseTo(0)
    expect(confidenceOf({ a: 1 })).toBe(1)
  })
})
