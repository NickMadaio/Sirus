import { SirusError } from '@sirus/contracts'
import { describe, expect, it } from 'vitest'
import { ask, MAX_REPLY_CHARS, MAX_REPLY_TOKENS } from './chat-outcome.js'
import { makeContext } from './testing/context.js'
import { reply } from './testing/scripted-provider.js'

const messages = [{ role: 'user', content: 'hi' }] as const

describe('ask', () => {
  it('collects content, thinking, calls and stats, and sends the fixed settings', async () => {
    const { ctx, provider } = makeContext(() =>
      reply({
        content: 'a',
        thinking: 'b',
        calls: [['add', { a: 1, b: 2 }]],
        stats: { evalTokens: 7 },
      }),
    )
    const out = await ask(ctx, { messages, tools: [], think: false, format: 'json' })
    expect(out).toMatchObject({ content: 'a', thinking: 'b', error: undefined, truncated: false })
    expect(out.calls).toHaveLength(1)
    expect(out.stats?.evalTokens).toBe(7)
    expect(out.elapsedMs).toBe(100)
    expect(provider.requests[0]).toMatchObject({
      numCtx: 16384,
      keepAlive: 86400,
      maxTokens: MAX_REPLY_TOKENS,
      temperature: 0,
      think: false,
      format: 'json',
    })
  })

  it('omits tools, format and think when not given', async () => {
    const { ctx, provider } = makeContext(() => reply({ content: 'a' }))
    await ask(ctx, { messages })
    expect(provider.requests[0]).not.toHaveProperty('tools')
    expect(provider.requests[0]).not.toHaveProperty('think')
    expect(provider.requests[0]).not.toHaveProperty('format')
  })

  it('sends no think field to a model whose runtime does not list thinking', async () => {
    const { ctx, provider } = makeContext(() => reply({ content: 'a' }))
    const quiet = {
      ...ctx,
      details: { ...ctx.details, capabilities: { ...ctx.details.capabilities, thinking: false } },
    }
    await ask(quiet, { messages, think: false })
    expect(provider.requests[0]).not.toHaveProperty('think')
  })

  it('turns an ordinary failure into an error outcome', async () => {
    const { ctx } = makeContext(() => new SirusError('context_overflow', 'too long'))
    expect((await ask(ctx, { messages })).error).toBe('too long')
  })

  it('wraps a non-Sirus failure', async () => {
    const { ctx } = makeContext(() => {
      throw new TypeError('boom')
    })
    expect((await ask(ctx, { messages })).error).toBe('boom')
  })

  it.each(['provider_unreachable', 'model_not_found', 'memory_insufficient', 'cancelled'] as const)(
    'rethrows %s',
    async (code) => {
      const { ctx } = makeContext(() => new SirusError(code, 'fatal'))
      await expect(ask(ctx, { messages })).rejects.toMatchObject({ code })
    },
  )

  it('rethrows when the caller aborted', async () => {
    const controller = new AbortController()
    const { ctx } = makeContext(() => new SirusError('timeout', 'x'), { signal: controller.signal })
    controller.abort()
    await expect(ask(ctx, { messages })).rejects.toBeInstanceOf(SirusError)
  })

  it('cuts off a runaway reply', async () => {
    const { ctx } = makeContext(() =>
      reply({ thinking: 'x'.repeat(MAX_REPLY_CHARS + 1), content: 'late' }),
    )
    const out = await ask(ctx, { messages })
    expect(out.truncated).toBe(true)
    expect(out.content).toBe('')
  })
})
