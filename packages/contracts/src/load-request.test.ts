import { describe, expect, it } from 'vitest'
import { LoadRequestSchema, NUM_CTX_MAX, NUM_CTX_MIN, NumCtxSchema } from './load-request.js'

const ok = { model: 'm:4b', numCtx: 8192, keepAliveSeconds: 300 }

describe('LoadRequestSchema', () => {
  it('accepts a context from 512 to 1048576 tokens', () => {
    expect(NUM_CTX_MIN).toBe(512)
    expect(NUM_CTX_MAX).toBe(1_048_576)
    for (const numCtx of [512, 8192, 1_048_576]) {
      expect(LoadRequestSchema.safeParse({ ...ok, numCtx }).success).toBe(true)
    }
  })

  it.each([511, 1_048_577, 4096.5, 0, -1, Number.NaN])('rejects a context of %s', (numCtx) => {
    expect(LoadRequestSchema.safeParse({ ...ok, numCtx }).success).toBe(false)
    expect(NumCtxSchema.safeParse(numCtx).success).toBe(false)
  })

  it('takes a positive keep-alive or -1, never 0 (that would unload)', () => {
    expect(LoadRequestSchema.safeParse({ ...ok, keepAliveSeconds: -1 }).success).toBe(true)
    for (const keepAliveSeconds of [0, -2, 1.5]) {
      expect(LoadRequestSchema.safeParse({ ...ok, keepAliveSeconds }).success).toBe(false)
    }
  })

  it('needs a model name', () => {
    expect(LoadRequestSchema.safeParse({ ...ok, model: '' }).success).toBe(false)
  })
})
