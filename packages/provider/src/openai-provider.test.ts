import { describe, expect, it } from 'vitest'
import { type ChatRequest, createSequentialIdGen } from '@sirus/contracts'
import {
  bytePieces,
  collect,
  fakeFetch,
  fixture,
  hangingFetch,
  jsonResponse,
  streamResponse,
} from './fake-fetch.testing.js'
import { createOpenAICompatibleProvider } from './openai-provider.js'
import { buildOpenAIBody } from './openai-request.js'

const BASE = 'http://llama.test:8080'
const never = new AbortController().signal
const request: ChatRequest = {
  model: 'local-model',
  messages: [{ role: 'user', content: 'hi' }],
  numCtx: 8192,
  keepAlive: 100,
  think: true,
}

function chatProvider(body: string, size: number, apiKey?: string) {
  const fake = fakeFetch((_url, init) => streamResponse(bytePieces(body, size), init?.signal))
  const provider = createOpenAICompatibleProvider({
    baseUrl: `${BASE}/`,
    fetch: fake.fetch,
    ids: createSequentialIdGen(),
    kind: 'openai-compatible',
    ...(apiKey === undefined ? {} : { apiKey }),
  })
  return { provider, fake }
}

async function failure(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise
  } catch (error) {
    return error
  }
  throw new Error('expected a rejection')
}

describe('openai chat streaming', () => {
  for (const size of [1, 9, 1000]) {
    it(`parses SSE text and usage across ${String(size)}-byte pieces`, async () => {
      const { provider, fake } = chatProvider(fixture('openai-text.txt'), size, 'secret')
      const chunks = await collect(provider.chat(request, never))
      expect(chunks.slice(0, 3)).toEqual([
        { type: 'thinking', delta: 'Thinking.' },
        { type: 'content', delta: 'Hello' },
        { type: 'content', delta: ' there' },
      ])
      expect(chunks[3]).toMatchObject({
        type: 'done',
        stats: {
          doneReason: 'stop',
          promptTokens: 14,
          evalTokens: 5,
          evalDurationMs: 120.25,
          promptEvalDurationMs: 40.5,
          loadDurationMs: 0,
        },
      })
      expect(fake.calls[0]?.url).toBe(`${BASE}/v1/chat/completions`)
      expect(fake.calls[0]?.init?.headers).toMatchObject({ authorization: 'Bearer secret' })
    })
  }

  it('accumulates tool-call fragments by index and emits complete calls once', async () => {
    const { provider } = chatProvider(fixture('openai-tool-call.txt'), 17)
    const chunks = await collect(provider.chat(request, never))
    expect(chunks).toEqual([
      {
        type: 'toolCalls',
        calls: [
          { id: 'call_1', name: 'get_weather', arguments: { city: 'Paris' } },
          { id: 'call_1', name: 'get_time', arguments: {} },
        ],
      },
      expect.anything(),
    ])
    expect(chunks[1]).toMatchObject({ type: 'done', stats: { doneReason: 'tool_calls' } })
  })

  it('throws invalid_tool_call carrying the raw text for broken or non-object arguments', async () => {
    for (const args of ['{"city":', '[1]']) {
      const event = {
        choices: [
          {
            delta: {
              tool_calls: [{ index: 0, id: 'c', function: { name: 'f', arguments: args } }],
            },
          },
        ],
      }
      const { provider } = chatProvider(`data: ${JSON.stringify(event)}\n\ndata: [DONE]\n\n`, 11)
      const error = await failure(collect(provider.chat(request, never)))
      expect(error).toMatchObject({ code: 'invalid_tool_call', details: { name: 'f', raw: args } })
    }
  })

  it('joins the data fields of one SSE event with a newline', async () => {
    const body =
      'data: {"choices":[{"delta":\ndata: {"content":"hi"}}]}\n\n' +
      'data: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n'
    const { provider } = chatProvider(body, 7)
    const chunks = await collect(provider.chat(request, never))
    expect(chunks[0]).toEqual({ type: 'content', delta: 'hi' })
  })

  it('handles fragments without an index and with a missing id, and maps length', async () => {
    const events = [
      {
        choices: [
          { delta: { tool_calls: [{ id: 'x', function: { name: 'f', arguments: '{"a"' } }] } },
        ],
      },
      {
        choices: [
          { delta: { tool_calls: [{ function: { arguments: ':1}' } }] }, finish_reason: 'length' },
        ],
      },
      { choices: [{ delta: { tool_calls: [{ index: 3, function: { name: 'g' } }] } }] },
    ]
    const body = `${events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join('')}data: [DONE]\n`
    const { provider } = chatProvider(body, 13)
    const chunks = await collect(provider.chat(request, never))
    expect(chunks[0]).toEqual({
      type: 'toolCalls',
      calls: [
        { id: 'x', name: 'f', arguments: { a: 1 } },
        { id: 'call_1', name: 'g', arguments: {} },
      ],
    })
    expect(chunks[1]).toMatchObject({ stats: { doneReason: 'length' } })
  })

  it('maps other finish reasons and ends cleanly without [DONE] after a finish reason', async () => {
    const body =
      'data: {"choices":[{"delta":{"content":"x"},"finish_reason":"content_filter"}]}\n\n'
    const { provider } = chatProvider(body, 6)
    expect((await collect(provider.chat(request, never))).at(-1)).toMatchObject({
      stats: { doneReason: 'other' },
    })
  })

  it('fails when the stream stops early, reports mid-stream errors, and ignores blanks', async () => {
    const early = chatProvider('data: {"choices":[{"delta":{"content":"x"}}]}\n\n', 5).provider
    expect(await failure(collect(early.chat(request, never)))).toMatchObject({
      code: 'provider_unreachable',
    })
    for (const error of ['boom', { message: 'object boom' }, {}]) {
      const { provider } = chatProvider(`data:\n\ndata: ${JSON.stringify({ error })}\n\n`, 7)
      expect(await failure(collect(provider.chat(request, never)))).toMatchObject({
        code: 'internal',
      })
    }
  })

  it('maps HTTP 404 to model_not_found, and a refused connection to provider_unreachable', async () => {
    const missing = fakeFetch(
      () => new Response('{"error":{"message":"model not found"}}', { status: 404 }),
    )
    const a = createOpenAICompatibleProvider({
      baseUrl: BASE,
      fetch: missing.fetch,
      kind: 'openai-compatible',
    })
    expect(await failure(collect(a.chat(request, never)))).toMatchObject({
      code: 'model_not_found',
    })
    const b = createOpenAICompatibleProvider({
      baseUrl: BASE,
      fetch: () =>
        Promise.reject(new TypeError('fetch failed', { cause: { code: 'ECONNREFUSED' } })),
    })
    expect(await failure(collect(b.chat(request, never)))).toMatchObject({
      code: 'provider_unreachable',
    })
  })

  it('cancels on abort and times out on a stalled first byte', async () => {
    const fake = fakeFetch((_url, init) => streamResponse([], init?.signal, { stall: true }))
    const provider = createOpenAICompatibleProvider({ baseUrl: BASE, fetch: fake.fetch })
    const controller = new AbortController()
    const pending = failure(collect(provider.chat(request, controller.signal)))
    setTimeout(() => {
      controller.abort()
    }, 10)
    expect(await pending).toMatchObject({ code: 'cancelled' })
    const slow = createOpenAICompatibleProvider({
      baseUrl: BASE,
      fetch: hangingFetch(),
      timeouts: { firstTokenMs: 10 },
    })
    expect(await failure(collect(slow.chat(request, never)))).toMatchObject({ code: 'timeout' })
  })
})

describe('buildOpenAIBody', () => {
  it('maps maxTokens to max_tokens', () => {
    expect(buildOpenAIBody({ ...request, maxTokens: 256 })).toMatchObject({ max_tokens: 256 })
    expect(buildOpenAIBody(request)).not.toHaveProperty('max_tokens')
  })

  it('ignores numCtx, keepAlive and think, and maps messages and tools', () => {
    const body = buildOpenAIBody({
      ...request,
      temperature: 0.5,
      seed: 3,
      tools: [{ name: 'f', description: 'd', parameters: { type: 'object' } }],
      messages: [
        { role: 'system', content: 's' },
        { role: 'user', content: 'u', images: ['QUJD'] },
        {
          role: 'assistant',
          content: '',
          toolCalls: [{ id: 'c1', name: 'f', arguments: { a: 1 } }],
        },
        { role: 'assistant', content: 'plain' },
        { role: 'tool', content: 'r', toolCallId: 'c1', name: 'f' },
      ],
    })
    expect(JSON.stringify(body)).not.toMatch(/num_ctx|keep_alive|8192/)
    expect(body).toMatchObject({
      stream: true,
      temperature: 0.5,
      seed: 3,
      tools: [
        {
          type: 'function',
          function: { name: 'f', description: 'd', parameters: { type: 'object' } },
        },
      ],
    })
    expect(body.messages).toEqual([
      { role: 'system', content: 's' },
      {
        role: 'user',
        content: [
          { type: 'text', text: 'u' },
          { type: 'image_url', image_url: { url: 'data:image/png;base64,QUJD' } },
        ],
      },
      {
        role: 'assistant',
        content: '',
        tool_calls: [{ id: 'c1', type: 'function', function: { name: 'f', arguments: '{"a":1}' } }],
      },
      { role: 'assistant', content: 'plain' },
      { role: 'tool', tool_call_id: 'c1', content: 'r' },
    ])
  })

  it('maps format to response_format', () => {
    const schema = { type: 'object' as const, properties: { a: { type: 'string' } } }
    expect(buildOpenAIBody({ ...request, format: schema })).toMatchObject({
      response_format: { type: 'json_schema', json_schema: { name: 'response', schema } },
    })
    expect(buildOpenAIBody({ ...request, format: 'json' })).toMatchObject({
      response_format: { type: 'json_object' },
    })
    expect(buildOpenAIBody({ ...request, tools: [] })).not.toHaveProperty('tools')
  })
})

describe('openai metadata', () => {
  const models = { data: [{ id: 'a', created: 1 }, { id: 'b' }] }

  it('lists /v1/models; loadedModels returns the same list with unknown sizes', async () => {
    const fake = fakeFetch(() => jsonResponse(models))
    const provider = createOpenAICompatibleProvider({
      baseUrl: BASE,
      fetch: fake.fetch,
      id: 'lm',
      apiKey: 'k',
    })
    expect(provider.id).toBe('lm')
    expect((await provider.listModels()).map((model) => model.name)).toEqual(['a', 'b'])
    expect(await provider.loadedModels(never)).toMatchObject([
      { name: 'a', sizeBytes: 0 },
      { name: 'b' },
    ])
    expect(fake.calls[0]).toMatchObject({ url: `${BASE}/v1/models` })
  })

  it('showModel is minimal and fails for an unlisted model', async () => {
    const fake = fakeFetch(() => jsonResponse(models))
    const provider = createOpenAICompatibleProvider({ baseUrl: BASE, fetch: fake.fetch })
    expect(await provider.showModel('a')).toMatchObject({
      name: 'a',
      capabilities: { tools: false },
    })
    expect(await failure(provider.showModel('zzz'))).toMatchObject({ code: 'model_not_found' })
  })

  it('uses the global fetch when none is given', () => {
    expect(createOpenAICompatibleProvider({ baseUrl: BASE }).kind).toBe('openai-compatible')
  })
})
