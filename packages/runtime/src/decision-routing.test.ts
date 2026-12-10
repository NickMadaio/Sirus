import { describe, expect, it } from 'vitest'
import type { DecisionBackend, DecisionRequest, DecisionResponse } from '@sirus/decision'
import {
  askRoutingDecision,
  routeNote,
  type DecisionContext,
  type DecisionRoutingDeps,
} from './decision-routing.js'

const context: DecisionContext = {
  text: 'research the best usb hubs',
  gitRepo: false,
  skills: ['chat', 'research', 'code'],
  computerOn: false,
  explicitSkill: undefined,
  roster: [
    { name: 'qwen3.5:2b', digest: 'a', sizeBytes: 2.7e9, modifiedAt: '2026-01-01T00:00:00.000Z' },
    { name: 'qwen3.5:9b', digest: 'b', sizeBytes: 6.6e9, modifiedAt: '2026-01-01T00:00:00.000Z' },
  ],
  loaded: [{ name: 'qwen3.5:2b', sizeBytes: 2.7e9 }] as unknown as DecisionContext['loaded'],
}

interface Pick {
  skill: [string, number]
  model: [string, number]
  clarify?: [number, number]
}

function backendFor(pick: Pick, seen: DecisionRequest[] = []): DecisionBackend {
  return {
    id: 'fake',
    decide: (request): Promise<DecisionResponse> => {
      seen.push(request)
      const answers: DecisionResponse['answers'] = {}
      const choose = (name: string, [choice, confidence]: [string, number]): void => {
        const options = (
          request.questions[name] as { criteria?: Record<string, unknown> } | undefined
        )?.criteria
        if (options === undefined) return
        answers[name] = {
          type: 'choice',
          choice,
          probabilities: Object.fromEntries(
            Object.keys(options).map((o) => [o, o === choice ? 1 : 0]),
          ),
          confidence,
        }
      }
      choose('skill', pick.skill)
      choose('model', pick.model)
      if (pick.clarify !== undefined && request.questions.clarify !== undefined) {
        answers.clarify = {
          type: 'score',
          score: pick.clarify[0],
          probabilities: { '0': 1 - pick.clarify[0], '1': pick.clarify[0] },
          confidence: pick.clarify[1],
        }
      }
      return Promise.resolve({ model: request.model, answers })
    },
  }
}

const deps = (backend: DecisionBackend, patch: Partial<DecisionRoutingDeps> = {}) => ({
  backend,
  model: 'tev1:0.8b',
  minConfidence: 0.55,
  timeoutMs: 1500,
  shuffle: false,
  ...patch,
})

describe('askRoutingDecision', () => {
  it('uses a confident skill and role, and sends a compact state', async () => {
    const seen: DecisionRequest[] = []
    const backend = backendFor({ skill: ['research', 0.82], model: ['standard', 0.7] }, seen)
    const result = await askRoutingDecision(deps(backend), context)
    expect(result).toMatchObject({
      skill: 'research',
      role: 'standard',
      stay: false,
      model: 'tev1:0.8b',
    })
    expect(result?.confidence).toBeCloseTo(0.82)
    const state = seen[0]?.state ?? ''
    expect(state).toContain('research the best usb hubs')
    expect(state).toContain('qwen3.5:2b')
    expect(state).toContain('Computer use: off')
    expect(Object.keys((seen[0]?.questions.skill as { criteria: object }).criteria)).not.toContain(
      'computer',
    )
  })

  it('offers the computer skill only when computer use is on', async () => {
    const seen: DecisionRequest[] = []
    const backend = backendFor({ skill: ['computer', 0.9], model: ['small', 0.9] }, seen)
    const result = await askRoutingDecision(deps(backend), {
      ...context,
      computerOn: true,
      skills: [...context.skills, 'computer'],
    })
    expect(result?.skill).toBe('computer')
    expect(Object.keys((seen[0]?.questions.skill as { criteria: object }).criteria)).toContain(
      'computer',
    )
  })

  it('ignores an answer below the confidence threshold, per question', async () => {
    const backend = backendFor({ skill: ['code', 0.3], model: ['coder', 0.9] })
    const result = await askRoutingDecision(deps(backend), context)
    expect(result?.skill).toBeUndefined()
    expect(result?.role).toBe('coder')
    const none = await askRoutingDecision(
      deps(backendFor({ skill: ['code', 0.1], model: ['coder', 0.1] })),
      context,
    )
    expect(none).toBeUndefined()
  })

  it('stays on the current model when told to', async () => {
    const result = await askRoutingDecision(
      deps(backendFor({ skill: ['chat', 0.9], model: ['stay', 0.9] })),
      context,
    )
    expect(result).toMatchObject({ stay: true, role: undefined })
  })

  it('does not ask which skill when the user named one', async () => {
    const seen: DecisionRequest[] = []
    const backend = backendFor({ skill: ['chat', 0.9], model: ['coder', 0.9] }, seen)
    const result = await askRoutingDecision(deps(backend), { ...context, explicitSkill: 'code' })
    expect(seen[0]?.questions.skill).toBeUndefined()
    expect(result?.skill).toBeUndefined()
    expect(result?.role).toBe('coder')
  })

  it('flags an ambiguous request for a question first', async () => {
    const backend = backendFor({ skill: ['chat', 0.9], model: ['small', 0.9], clarify: [0.9, 0.8] })
    expect((await askRoutingDecision(deps(backend), context))?.clarify).toBe(true)
    const clear = backendFor({ skill: ['chat', 0.9], model: ['small', 0.9], clarify: [0.1, 0.8] })
    expect((await askRoutingDecision(deps(clear), context))?.clarify).toBe(false)
  })

  it('returns nothing when the backend fails or is cancelled', async () => {
    const broken: DecisionBackend = { id: 'x', decide: () => Promise.reject(new Error('down')) }
    expect(await askRoutingDecision(deps(broken), context)).toBeUndefined()
    const controller = new AbortController()
    controller.abort()
    expect(
      await askRoutingDecision(
        deps(backendFor({ skill: ['chat', 1], model: ['small', 1] })),
        context,
        controller.signal,
      ),
    ).toBeUndefined()
  })

  it('gives up after the latency budget', async () => {
    const slow: DecisionBackend = {
      id: 'slow',
      decide: (_request, signal) =>
        new Promise((_resolve, reject) => {
          signal?.addEventListener('abort', () => {
            reject(new Error('aborted'))
          })
        }),
    }
    expect(await askRoutingDecision(deps(slow, { timeoutMs: 20 }), context)).toBeUndefined()
  })
})

describe('routeNote', () => {
  it('says what was decided and on which model', () => {
    const record = {
      model: 'tev1:0.8b',
      skill: 'research',
      role: 'standard',
      stay: false,
      clarify: false,
      confidence: 0.82,
    } as const
    expect(routeNote(record, 'qwen3.5:9b')).toBe(
      'Routed by tev1:0.8b → research on qwen3.5:9b (82%)',
    )
    expect(routeNote({ ...record, skill: undefined }, 'qwen3.5:9b')).toBe(
      'Routed by tev1:0.8b → qwen3.5:9b (82%)',
    )
    expect(routeNote({ ...record, clarify: true }, 'm')).toContain('asking first')
  })
})
