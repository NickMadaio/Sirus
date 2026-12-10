import { describe, expect, it } from 'vitest'
import { fakeFetch, jsonResponse } from './fake-fetch.testing.js'
import { createOllamaProvider } from './ollama-provider.js'

const BASE = 'http://ollama.test'
const never = new AbortController().signal

async function failure(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise
  } catch (error) {
    return error
  }
  throw new Error('expected a rejection')
}

describe('metadata endpoints', () => {
  const tags = {
    models: [
      {
        name: 'qwen3.5:9b',
        digest: 'abc123',
        size: 6670075820,
        modified_at: '2026-12-01T10:00:00.123456+11:00',
        details: { family: 'qwen35', parameter_size: '9.7B', quantization_level: 'Q4_K_M' },
      },
      { name: 'bare', digest: 'def456', size: 10, details: { family: '' } },
    ],
  }

  it('lists models from /api/tags', async () => {
    const fake = fakeFetch(() => jsonResponse(tags))
    const provider = createOllamaProvider({ baseUrl: BASE, fetch: fake.fetch })
    expect(await provider.listModels(never)).toEqual([
      {
        name: 'qwen3.5:9b',
        digest: 'abc123',
        sizeBytes: 6670075820,
        modifiedAt: '2026-11-30T23:00:00.123Z',
        family: 'qwen35',
        parameterSize: '9.7B',
        quantization: 'Q4_K_M',
      },
      { name: 'bare', digest: 'def456', sizeBytes: 10 },
    ])
    expect(fake.calls[0]).toMatchObject({ url: `${BASE}/api/tags`, init: { method: 'GET' } })
  })

  it('marks a model the runtime reports as hosted elsewhere', async () => {
    const fake = fakeFetch(() =>
      jsonResponse({
        models: [
          { name: 'big:latest', digest: 'x1', size: 1, remote_host: 'https://ollama.com:443' },
          { name: 'local', digest: 'x2', size: 1 },
        ],
      }),
    )
    const provider = createOllamaProvider({ baseUrl: BASE, fetch: fake.fetch })
    const listed = await provider.listModels(never)
    expect(listed.map((info) => info.remote)).toEqual([true, undefined])
  })

  it('lists resident models from /api/ps, mapping missing and zero expiries to far future', async () => {
    const fake = fakeFetch(() =>
      jsonResponse({
        models: [
          {
            name: 'qwen3.5:9b',
            digest: 'abc',
            size: 100,
            size_vram: 90,
            context_length: 32768,
            expires_at: '2026-12-10T01:06:56.233008Z',
          },
          { name: 'a', digest: 'b', size: 1, expires_at: '0001-01-01T00:00:00Z' },
          { name: 'c', digest: 'd', size: 1, expires_at: 'garbage', context_length: 0 },
        ],
      }),
    )
    const loaded = await createOllamaProvider({ baseUrl: BASE, fetch: fake.fetch }).loadedModels()
    expect(loaded[0]).toEqual({
      name: 'qwen3.5:9b',
      digest: 'abc',
      sizeBytes: 100,
      vramBytes: 90,
      contextLength: 32768,
      expiresAt: '2026-12-10T01:06:56.233Z',
    })
    expect(loaded[1]).toMatchObject({
      vramBytes: 0,
      contextLength: 1,
      expiresAt: '9999-12-31T23:59:59.000Z',
    })
    expect(loaded[2]).toMatchObject({ expiresAt: '9999-12-31T23:59:59.000Z', contextLength: 1 })
  })

  it('shows details with capabilities and context_length from model_info', async () => {
    const fake = fakeFetch(() =>
      jsonResponse({
        details: {
          family: 'qwen35',
          families: ['qwen35', 'vl'],
          parameter_size: '9.7B',
          quantization_level: 'Q4_K_M',
        },
        model_info: { 'general.architecture': 'qwen35', 'qwen35.context_length': 262144 },
        capabilities: ['completion', 'tools', 'thinking'],
      }),
    )
    const provider = createOllamaProvider({ baseUrl: BASE, fetch: fake.fetch, id: 'main' })
    expect(provider.id).toBe('main')
    expect(await provider.showModel('qwen3.5:9b')).toEqual({
      name: 'qwen3.5:9b',
      families: ['qwen35', 'vl'],
      parameterSize: '9.7B',
      quantization: 'Q4_K_M',
      capabilities: { tools: true, vision: false, thinking: true, embedding: false },
      maxContext: 262144,
    })
    expect(JSON.parse(fake.calls[0]?.init?.body as string)).toEqual({ model: 'qwen3.5:9b' })
  })

  it('falls back to the single family, and fails clearly without a context length', async () => {
    const withFamily = fakeFetch(() =>
      jsonResponse({ details: { family: 'llama' }, model_info: { 'llama.context_length': 8192 } }),
    )
    expect(
      await createOllamaProvider({ baseUrl: BASE, fetch: withFamily.fetch }).showModel('m'),
    ).toMatchObject({
      families: ['llama'],
      parameterSize: '',
      maxContext: 8192,
    })
    for (const body of [{}, { model_info: { 'x.context_length': 'big' } }]) {
      const fake = fakeFetch(() => jsonResponse(body))
      const provider = createOllamaProvider({ baseUrl: BASE, fetch: fake.fetch })
      expect(await failure(provider.showModel('m'))).toMatchObject({ code: 'unsupported' })
    }
  })

  it('maps a missing model on show and rejects bad bodies', async () => {
    const missing = fakeFetch(() => jsonResponse({ error: "model 'x' not found" }, 404))
    expect(
      await failure(createOllamaProvider({ baseUrl: BASE, fetch: missing.fetch }).showModel('x')),
    ).toMatchObject({
      code: 'model_not_found',
    })
    const bad = fakeFetch(() => jsonResponse({ models: 'nope' }))
    expect(
      await failure(createOllamaProvider({ baseUrl: BASE, fetch: bad.fetch }).listModels()),
    ).toMatchObject({
      code: 'internal',
    })
  })

  it('uses the global fetch when none is given', () => {
    expect(createOllamaProvider({ baseUrl: BASE }).kind).toBe('ollama')
  })
})
