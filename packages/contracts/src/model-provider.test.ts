import { describe, expect, expectTypeOf, it } from 'vitest'
import type { ChatRequest } from './chat-request.js'
import type { ModelDetails } from './model-info.js'
import { PROVIDER_KINDS, ProviderKindSchema, type ModelProvider } from './model-provider.js'
import type { ProviderChunk } from './provider-chunk.js'

const details: ModelDetails = {
  name: 'fake',
  families: [],
  parameterSize: '1B',
  quantization: 'F16',
  capabilities: { tools: true, vision: false, thinking: false, embedding: false },
  maxContext: 8192,
}

function fakeProvider(chunks: readonly ProviderChunk[]): ModelProvider {
  return {
    id: 'fake',
    kind: 'ollama',
    async *chat(_request: ChatRequest, signal: AbortSignal) {
      for (const chunk of chunks) {
        if (signal.aborted) return
        yield await Promise.resolve(chunk)
      }
    },
    listModels: () => Promise.resolve([]),
    loadedModels: () => Promise.resolve([]),
    showModel: () => Promise.resolve(details),
  }
}

describe('ProviderKindSchema', () => {
  it('lists the three provider kinds', () => {
    expect(PROVIDER_KINDS).toEqual(['ollama', 'openai-compatible', 'cloud'])
    expect(ProviderKindSchema.safeParse('lmstudio').success).toBe(false)
  })
})

describe('ModelProvider', () => {
  it('streams chunks from chat and stops on abort', async () => {
    const provider = fakeProvider([
      { type: 'content', delta: 'hi' },
      {
        type: 'done',
        stats: {
          loadDurationMs: 0,
          promptTokens: 1,
          evalTokens: 1,
          totalDurationMs: 1,
          doneReason: 'stop',
        },
      },
    ])
    const request: ChatRequest = {
      model: 'fake',
      messages: [{ role: 'user', content: 'hi' }],
      numCtx: 8192,
    }
    const seen: ProviderChunk['type'][] = []
    for await (const chunk of provider.chat(request, new AbortController().signal)) {
      seen.push(chunk.type)
    }
    expect(seen).toEqual(['content', 'done'])

    const aborted = new AbortController()
    aborted.abort()
    const none: ProviderChunk[] = []
    for await (const chunk of provider.chat(request, aborted.signal)) none.push(chunk)
    expect(none).toEqual([])
    await expect(provider.showModel('fake')).resolves.toEqual(details)
  })

  it('exposes readonly lists', () => {
    expectTypeOf<Awaited<ReturnType<ModelProvider['listModels']>>>().toExtend<readonly unknown[]>()
  })
})
