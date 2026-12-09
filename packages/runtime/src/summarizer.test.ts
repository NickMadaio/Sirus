import { describe, expect, it } from 'vitest'
import type { ChatMessage, ChatRequest, ProviderChunk } from '@sirus/contracts'
import type { RouterModel } from '@sirus/router'
import { createSummarizer, SUMMARY_SYSTEM_PROMPT, summaryRequest } from './summarizer.js'
import { scriptedProvider, say } from './testing/harness.js'

const messages: readonly ChatMessage[] = [
  { role: 'user', content: 'Deploy to staging-7 on port 8443' },
  { role: 'assistant', content: 'Done. I chose blue/green.' },
]

function router(provider: RouterModel['provider'], extra: Partial<RouterModel> = {}): RouterModel {
  return { provider, model: 'small:4b', numCtx: 16384, keepAlive: 1800, think: false, ...extra }
}

describe('summaryRequest', () => {
  it('uses the loaded context and keep-alive, no thinking, and asks for names and numbers', () => {
    const request = summaryRequest(router(scriptedProvider({ script: [] })), messages, 400)
    expect(request).toMatchObject({
      model: 'small:4b',
      numCtx: 16384,
      keepAlive: 1800,
      think: false,
      maxTokens: 400,
      temperature: 0,
    })
    expect(request.messages[0]).toEqual({ role: 'system', content: SUMMARY_SYSTEM_PROMPT })
    expect(SUMMARY_SYSTEM_PROMPT).toMatch(/names, numbers, file paths, decisions/i)
    expect(request.messages[1]?.content).toContain('User: Deploy to staging-7 on port 8443')
  })

  it('leaves `think` out for a model that rejects the field', () => {
    const request = summaryRequest(
      router(scriptedProvider({ script: [] }), { think: 'omit' }),
      messages,
      100,
    )
    expect('think' in request).toBe(false)
  })

  it('refuses a transcript longer than the model context instead of cutting it', () => {
    const long: ChatMessage[] = Array.from({ length: 400 }, (_, i) => ({
      role: 'user',
      content: `line ${String(i)} ${'x'.repeat(100)}`,
    }))
    const small = router(scriptedProvider({ script: [] }), { numCtx: 2048 })
    expect(() => summaryRequest(small, long, 300)).toThrow(/does not fit/)
  })
})

describe('createSummarizer', () => {
  it('sizes a chunk from the loaded context of the model it will use', async () => {
    const provider = scriptedProvider({ script: [] })
    const big = createSummarizer({
      resolve: () => Promise.resolve(router(provider)),
      signal: new AbortController().signal,
    })
    const small = createSummarizer({
      resolve: () => Promise.resolve(router(provider, { numCtx: 4096 })),
      signal: new AbortController().signal,
    })
    const large = await big.chunkTokens(500)
    const little = await small.chunkTokens(500)
    expect(little).toBeLessThan(large)
    expect(little + 500 * 2).toBeLessThan(4096)
  })

  it('returns the reply with thinking removed', async () => {
    const provider = scriptedProvider({ script: [say('<think>hmm</think>Plan B was chosen.')] })
    const { summarize } = createSummarizer({
      resolve: () => Promise.resolve(router(provider)),
      signal: new AbortController().signal,
    })
    expect(await summarize(messages, { maxTokens: 300 })).toBe('Plan B was chosen.')
    expect(provider.requests()).toHaveLength(1)
  })

  it('resolves the model once, however many calls', async () => {
    const provider = scriptedProvider({ script: [say('a'), say('b')] })
    let resolved = 0
    const { summarize } = createSummarizer({
      resolve: () => {
        resolved += 1
        return Promise.resolve(router(provider))
      },
      signal: new AbortController().signal,
    })
    await summarize(messages, { maxTokens: 100 })
    await summarize(messages, { maxTokens: 100 })
    expect(resolved).toBe(1)
  })

  it('fails when the call is cancelled or times out', async () => {
    const hang = {
      ...scriptedProvider({ script: [] }),
      // eslint-disable-next-line require-yield
      chat: async function* (
        _request: ChatRequest,
        signal: AbortSignal,
      ): AsyncGenerator<ProviderChunk> {
        await new Promise<void>((resolve) => {
          signal.addEventListener('abort', () => {
            resolve()
          })
        })
        throw new Error('aborted')
      },
    }
    const { summarize } = createSummarizer({
      resolve: () => Promise.resolve(router(hang)),
      signal: new AbortController().signal,
      timeoutMs: 20,
    })
    await expect(summarize(messages, { maxTokens: 100 })).rejects.toThrow()
  })
})
