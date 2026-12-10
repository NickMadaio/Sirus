import { describe, expect, it } from 'vitest'
import type { DecisionBackend } from '@sirus/decision'
import { SAMPLE_REQUEST, sampleDecision } from './decision-sample.js'

function backend(answers: Record<string, unknown>): DecisionBackend {
  return {
    id: 'fake',
    decide: () => Promise.resolve({ model: 'tev1:0.8b', answers } as never),
  }
}
const choice = (name: string) => ({
  type: 'choice',
  choice: name,
  probabilities: { [name]: 1, other: 0 },
  confidence: 0.9,
})

describe('sampleDecision', () => {
  it('reports the picks with their confidence, and how long it took', async () => {
    let t = 1000
    const result = await sampleDecision({
      backend: backend({
        skill: choice('research'),
        model: choice('standard'),
        clarify: {
          type: 'score',
          score: 0.1,
          probabilities: { '0': 0.9, '1': 0.1 },
          confidence: 0.8,
        },
      }),
      model: 'tev1:0.8b',
      now: () => (t += 150),
    })
    expect(result).toMatchObject({
      model: 'tev1:0.8b',
      sample: SAMPLE_REQUEST,
      skill: { choice: 'research' },
      role: { choice: 'standard' },
      clarify: false,
      ms: 150,
    })
  })

  it('throws when a question was not answered, or the call failed', async () => {
    await expect(
      sampleDecision({ backend: backend({ skill: choice('chat') }), model: 'm' }),
    ).rejects.toThrow(/did not answer/)
    const down: DecisionBackend = { id: 'x', decide: () => Promise.reject(new Error('down')) }
    await expect(sampleDecision({ backend: down, model: 'm' })).rejects.toThrow('down')
  })
})
