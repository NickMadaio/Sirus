import { describe, expect, it } from 'vitest'
import { createOllamaDecisionBackend } from './ollama-backend.js'
import type { DecisionRequest } from './schemas.js'

const request: DecisionRequest = {
  model: 'tev1:0.8b',
  state: 'hello',
  questions: { q: { type: 'noul', instructions: 'Is it?' } },
}
const ok = { model: 'tev1:0.8b', answers: { q: { type: 'noul', noul: 0.9 } } }
const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

describe('createOllamaDecisionBackend', () => {
  it('posts the request to /v1/systemone and validates the answer', async () => {
    let seen: { url: string; body: string } | undefined
    const backend = createOllamaDecisionBackend({
      baseUrl: 'http://127.0.0.1:11434/',
      fetch: (url, init) => {
        seen = { url, body: typeof init?.body === 'string' ? init.body : '' }
        return Promise.resolve(json(ok))
      },
    })
    const result = await backend.decide(request)
    expect(seen?.url).toBe('http://127.0.0.1:11434/v1/systemone')
    expect(JSON.parse(seen?.body ?? '{}')).toMatchObject({ model: 'tev1:0.8b' })
    expect(result.answers.q).toEqual({ type: 'noul', noul: 0.9 })
  })

  const failing = (fetch: (url: string, init?: RequestInit) => Promise<Response>) =>
    createOllamaDecisionBackend({ baseUrl: 'http://x', fetch, timeoutMs: 50 })

  it('says when the model is not installed', async () => {
    const backend = failing(() => Promise.resolve(json({ error: "model 'x' not found" }, 404)))
    await expect(backend.decide(request)).rejects.toMatchObject({ kind: 'not_found' })
  })

  it('tells a missing route from a missing model', async () => {
    const route = failing(() =>
      Promise.resolve(new Response('404 page not found', { status: 404 })),
    )
    await expect(route.decide(request)).rejects.toMatchObject({
      kind: 'unsupported',
      message: expect.stringContaining('0.35') as unknown,
    })
  })

  it('reports a refusal with the runtime message', async () => {
    const backend = failing(() => Promise.resolve(json({ error: 'too long' }, 400)))
    await expect(backend.decide(request)).rejects.toThrow(/too long/)
    const plain = failing(() => Promise.resolve(new Response('nope', { status: 500 })))
    await expect(plain.decide(request)).rejects.toThrow(/HTTP 500/)
  })

  it('rejects an answer of the wrong shape and an unreachable runtime', async () => {
    const odd = failing(() => Promise.resolve(json({ nope: true })))
    await expect(odd.decide(request)).rejects.toMatchObject({ kind: 'invalid' })
    const down = failing(() => Promise.reject(new TypeError('fetch failed')))
    await expect(down.decide(request)).rejects.toMatchObject({ kind: 'unreachable' })
  })

  it('times out and honours a cancel', async () => {
    const hang = (_url: string, init?: RequestInit): Promise<Response> =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(new DOMException('aborted', 'AbortError'))
        })
      })
    await expect(failing(hang).decide(request)).rejects.toMatchObject({ kind: 'timeout' })
    const controller = new AbortController()
    const pending = createOllamaDecisionBackend({ baseUrl: 'http://x', fetch: hang }).decide(
      request,
      controller.signal,
    )
    controller.abort()
    await expect(pending).rejects.toMatchObject({ kind: 'cancelled' })
  })

  it('refuses an invalid request before sending', async () => {
    const backend = failing(() => Promise.resolve(json(ok)))
    await expect(backend.decide({ ...request, state: ' ' })).rejects.toThrow()
  })
})
