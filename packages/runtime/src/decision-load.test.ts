import { describe, expect, it, vi } from 'vitest'
import { DecisionError, type DecisionBackend } from '@sirus/decision'
import { decisionLoadVia } from './decision-load.js'

const answer = { answers: {} } as never

describe('decisionLoadVia', () => {
  it('loads the model with one small, valid decision call that carries the keep-alive', async () => {
    const decide = vi.fn<DecisionBackend['decide']>(() => Promise.resolve(answer))
    const backend: DecisionBackend = { id: 'x', decide }
    const signal = new AbortController().signal
    await decisionLoadVia(backend)(
      { model: 'tev1:0.8b', numCtx: 4096, keepAliveSeconds: 1800 },
      signal,
    )
    const [request, passed] = decide.mock.calls[0] ?? []
    expect(request).toMatchObject({ model: 'tev1:0.8b', keep_alive: 1800 })
    expect(Object.keys((request as { questions: object }).questions)).toHaveLength(1)
    expect(passed).toBe(signal)
  })

  it('lets a refusal through, so the warm-up reports why', async () => {
    const backend: DecisionBackend = {
      id: 'x',
      decide: () => Promise.reject(new DecisionError('too old', 'unsupported')),
    }
    const load = decisionLoadVia(backend)({
      model: 'tev1:0.8b',
      numCtx: 4096,
      keepAliveSeconds: 60,
    })
    await expect(load).rejects.toThrow('too old')
  })
})
