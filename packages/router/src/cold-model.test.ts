import { QuestionSchema } from '@sirus/contracts'
import type { LoadPlan } from '@sirus/models'
import { describe, expect, it } from 'vitest'
import { decideCold, retryQuestion, type ColdInput } from './cold-model.js'

const plan = (patch: Partial<LoadPlan>): LoadPlan => ({
  action: 'ask_user',
  reason: 'large_cold_load',
  message: 'Loading big:27b takes about 20 s',
  numCtx: 32_768,
  wouldEvict: [],
  estimateMs: 19_600,
  ...patch,
})

const input = (patch: Partial<LoadPlan> = {}): ColdInput => ({
  model: 'big:27b',
  plan: plan(patch),
  usesBytes: 18_400_000_000,
  fallback: 'small:4b',
  questionId: 'question_1',
})

describe('decideCold', () => {
  it('asks, with the time and memory estimate and a way to keep the loaded model', () => {
    const decision = decideCold(input())
    if (decision.kind !== 'ask') throw new Error('expected a question')
    expect(QuestionSchema.safeParse(decision.question).success).toBe(true)
    expect(decision.question.prompt).toBe(
      "Use big:27b? It isn't loaded; loading takes about 20 s and uses about 18.4 GB.",
    )
    expect(decision.question.choices?.map((choice) => choice.label)).toEqual([
      'Load it',
      'Use small:4b instead',
    ])
    expect(decision.question.defaultChoiceId).toBe('keep')
  })

  it('asks for a quick load too', () => {
    const decision = decideCold(input({ action: 'load', estimateMs: 4_000 }))
    if (decision.kind !== 'ask') throw new Error('expected a question')
    expect(decision.question.prompt).toContain('about 4 s')
  })

  it('says "a while" when there is no estimate', () => {
    const unknown: LoadPlan = {
      action: 'ask_user',
      reason: 'large_cold_load',
      message: 'm',
      numCtx: 8192,
      wouldEvict: [],
    }
    const decision = decideCold({ ...input(), plan: unknown })
    expect(decision.kind === 'ask' && decision.question.prompt).toContain('takes a while')
  })

  it('uses a model that is already loaded without asking', () => {
    expect(decideCold(input({ action: 'use_loaded', reason: 'already_loaded' }))).toEqual({
      kind: 'use',
    })
  })

  it('never asks about a refused load: it falls back and says why', () => {
    const decision = decideCold(
      input({
        action: 'refuse',
        reason: 'blocked_by_foreign',
        message: 'No room without unloading models SIRUS did not load: other:9b',
      }),
    )
    expect(decision).toEqual({
      kind: 'fallback',
      note: 'Not using big:27b: No room without unloading models SIRUS did not load: other:9b. Using small:4b instead.',
    })
  })
})

describe('retryQuestion', () => {
  it('warns that a retry starts over and may repeat actions, with a count when known', () => {
    const base = { model: 'big:27b', fallback: 'small:4b', questionId: 'question_4' }
    expect(retryQuestion(base).prompt).toContain('starts over')
    expect(retryQuestion({ ...base, sideEffectCalls: 2 }).prompt).toContain(
      'small:4b already made 2 calls that change things',
    )
    expect(retryQuestion({ ...base, sideEffectCalls: 1 }).prompt).toContain(
      '1 call that changes things',
    )
    expect(retryQuestion({ ...base, sideEffectCalls: 0 }).prompt).not.toContain('already made')
  })

  it('offers a retry with the bigger model, with the estimate when cold', () => {
    const cold = retryQuestion({
      model: 'big:27b',
      fallback: 'small:4b',
      questionId: 'question_2',
      cold: { estimateMs: 19_600, usesBytes: 18_400_000_000 },
    })
    expect(cold.prompt).toContain('small:4b struggled with this. Retry with big:27b?')
    expect(cold.prompt).toContain('about 20 s')
    expect(cold.choices?.map((choice) => choice.id)).toEqual(['load', 'keep'])
    const warm = retryQuestion({ model: 'big:27b', fallback: 'small:4b', questionId: 'question_3' })
    expect(warm.prompt).toContain('already loaded')
    expect(QuestionSchema.safeParse(warm).success).toBe(true)
  })
})
