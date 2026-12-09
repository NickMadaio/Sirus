import { createOwnership } from '@sirus/models'
import type { ChatRequest, LoadedModel, ModelProvider, ProviderChunk } from '@sirus/contracts'
import { describe, expect, it } from 'vitest'
import { trackOwnership } from './owned-provider.js'
import { loadedModel } from './testing/models.js'

const NOW = Date.parse('2026-12-09T10:00:00.000Z')
const request: ChatRequest = {
  model: 'm',
  messages: [{ role: 'user', content: 'hi' }],
  numCtx: 8192,
  keepAlive: 300,
}
const chunk = { type: 'done' } as unknown as ProviderChunk

function setup(options: { failBeforeStream?: boolean; unreadable?: boolean } = {}) {
  const state: { loaded: readonly LoadedModel[] } = { loaded: [] }
  const base = {
    id: 'fake',
    kind: 'ollama',
    // eslint-disable-next-line @typescript-eslint/require-await
    async *chat(req: ChatRequest) {
      if (options.failBeforeStream === true) throw new Error('boom')
      state.loaded = [
        {
          ...loadedModel(req.model, req.numCtx),
          expiresAt: new Date(NOW + 300_000).toISOString(),
        },
      ]
      yield chunk
    },
    listModels: () => Promise.resolve([]),
    loadedModels: () =>
      options.unreadable === true
        ? Promise.reject(new Error('down'))
        : Promise.resolve(state.loaded),
    showModel: () => Promise.reject(new Error('unused')),
  } as unknown as ModelProvider
  const ownership = createOwnership()
  const provider = trackOwnership(base, ownership, () => NOW)
  return { provider, ownership, state }
}

async function drain(stream: AsyncIterable<ProviderChunk>): Promise<void> {
  for await (const part of stream) expect(part).toBeDefined()
}

describe('trackOwnership', () => {
  it('owns the model after its own request started streaming and the runtime shows it', async () => {
    const { provider, ownership } = setup()
    ownership.observe([], NOW)
    ownership.recordLoad('m', 8192, NOW)
    await drain(provider.chat(request, new AbortController().signal))
    expect(ownership.isOwned('m')).toBe(true)
  })

  it('does not own it when another app loaded it before the request went out', async () => {
    const { provider, ownership, state } = setup()
    ownership.observe([], NOW)
    ownership.recordLoad('m', 8192, NOW)
    state.loaded = [loadedModel('m', 8192)]
    await drain(provider.chat(request, new AbortController().signal))
    expect(ownership.isOwned('m')).toBe(false)
  })

  it('drops the pending load when the request fails before streaming', async () => {
    const { provider, ownership } = setup({ failBeforeStream: true })
    ownership.observe([], NOW)
    ownership.recordLoad('m', 8192, NOW)
    await expect(drain(provider.chat(request, new AbortController().signal))).rejects.toThrow()
    expect(ownership.phaseOf('m')).toBeUndefined()
  })

  it('fails closed when the runtime cannot be read', async () => {
    const { provider, ownership } = setup({ unreadable: true })
    ownership.observe([], NOW)
    ownership.recordLoad('m', 8192, NOW)
    await drain(provider.chat(request, new AbortController().signal))
    expect(ownership.isOwned('m')).toBe(false)
  })

  it('leaves runtimes that keep nothing resident untouched', () => {
    const other = { kind: 'openai-compatible' } as unknown as ModelProvider
    expect(trackOwnership(other, createOwnership(), () => NOW)).toBe(other)
  })
})
