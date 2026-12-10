import { describe, expect, it } from 'vitest'
import {
  type ChatRequest,
  createSequentialIdGen,
  isSirusError,
  type PullProgress,
} from '@sirus/contracts'
import {
  bytePieces,
  collect,
  fakeFetch,
  fixture,
  hangingFetch,
  jsonResponse,
  streamResponse,
} from './fake-fetch.testing.js'
import { createOllamaProvider } from './ollama-provider.js'

const request: ChatRequest = {
  model: 'qwen3.5:4b-q4_K_M',
  messages: [{ role: 'user', content: 'hi' }],
  numCtx: 16384,
  keepAlive: 86400,
}
const BASE = 'http://ollama.test'
const never = new AbortController().signal

function chatProvider(body: string, size: number) {
  const fake = fakeFetch((_url, init) => streamResponse(bytePieces(body, size), init?.signal))
  const provider = createOllamaProvider({
    baseUrl: `${BASE}/`,
    fetch: fake.fetch,
    ids: createSequentialIdGen(),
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

const noPull: AsyncIterable<PullProgress> = {
  [Symbol.asyncIterator]: () => ({ next: () => Promise.resolve({ done: true, value: undefined }) }),
}

describe('chat streaming', () => {
  for (const size of [1, 7, 64, 100_000]) {
    it(`streams plain text across ${String(size)}-byte pieces`, async () => {
      const { provider, fake } = chatProvider(fixture('ollama-plain.ndjson'), size)
      const chunks = await collect(provider.chat(request, never))
      expect(chunks.slice(0, 3)).toEqual([
        { type: 'content', delta: 'Hel' },
        { type: 'content', delta: 'lo, w' },
        { type: 'content', delta: 'orld — café ☕' },
      ])
      expect(chunks[3]).toEqual({
        type: 'done',
        stats: {
          loadDurationMs: 250,
          promptTokens: 26,
          evalTokens: 12,
          totalDurationMs: 1500,
          doneReason: 'stop',
          evalDurationMs: 900,
          promptEvalDurationMs: 100,
        },
      })
      expect(chunks).toHaveLength(4)
      expect(fake.calls[0]?.url).toBe(`${BASE}/api/chat`)
      expect(JSON.parse(fake.calls[0]?.init?.body as string)).toMatchObject({
        stream: true,
        keep_alive: 86400,
        options: { num_ctx: 16384 },
      })
    })
  }

  it('emits thinking before content', async () => {
    const { provider } = chatProvider(fixture('ollama-thinking.ndjson'), 13)
    const chunks = await collect(provider.chat(request, never))
    expect(chunks.map((chunk) => chunk.type)).toEqual(['thinking', 'thinking', 'content', 'done'])
  })

  it('keeps native ids, generates missing ones and reports tool_calls as the done reason', async () => {
    const { provider } = chatProvider(fixture('ollama-tool-call.ndjson'), 31)
    const chunks = await collect(provider.chat(request, never))
    expect(chunks[1]).toEqual({
      type: 'toolCalls',
      calls: [
        { id: 'call_abc123', name: 'get_weather', arguments: { city: 'Paris' } },
        { id: 'call_1', name: 'get_time', arguments: { zone: 'CET' } },
      ],
    })
    expect(chunks[2]).toMatchObject({ type: 'done', stats: { doneReason: 'tool_calls' } })
  })

  it('maps length, unknown reasons and missing durations', async () => {
    const line = (reason: string) =>
      `{"message":{"content":"x"},"done":true,"done_reason":"${reason}"}\n`
    for (const [reason, expected] of [
      ['length', 'length'],
      ['load', 'load'],
      ['weird', 'other'],
    ] as const) {
      const { provider } = chatProvider(line(reason), 5)
      const done = (await collect(provider.chat(request, never))).at(-1)
      expect(done).toMatchObject({
        stats: { doneReason: expected, loadDurationMs: 0, totalDurationMs: 0 },
      })
    }
  })

  it('skips blank lines and lines without a message', async () => {
    const { provider } = chatProvider('\n{"done":false}\n{"done":true}\n', 3)
    expect(await collect(provider.chat(request, never))).toMatchObject([{ type: 'done' }])
  })
})

describe('chat errors', () => {
  it('maps a mid-stream error line to memory_insufficient after the partial text', async () => {
    const { provider } = chatProvider(fixture('ollama-error-midstream.ndjson'), 20)
    const seen: unknown[] = []
    const error = await failure(
      (async () => {
        for await (const chunk of provider.chat(request, never)) seen.push(chunk)
      })(),
    )
    expect(seen).toEqual([{ type: 'content', delta: 'Partial' }])
    expect(error).toMatchObject({ code: 'memory_insufficient' })
  })

  it.each([
    ['model "x" not found, try pulling it first', 'model_not_found'],
    ['the prompt exceeds the context length', 'context_overflow'],
    ['something odd', 'internal'],
  ])('maps the error line %s to %s', async (message, code) => {
    const { provider } = chatProvider(`${JSON.stringify({ error: message })}\n`, 9)
    expect(await failure(collect(provider.chat(request, never)))).toMatchObject({ code })
  })

  it('maps a 404 body to model_not_found', async () => {
    const fake = fakeFetch(() => jsonResponse({ error: "model 'nope' not found" }, 404))
    const provider = createOllamaProvider({ baseUrl: BASE, fetch: fake.fetch })
    expect(await failure(collect(provider.chat(request, never)))).toMatchObject({
      code: 'model_not_found',
    })
  })

  it('maps other statuses: busy is retryable, the rest internal', async () => {
    const cases = [
      [503, 'provider_unreachable'],
      [500, 'internal'],
    ] as const
    for (const [status, code] of cases) {
      const fake = fakeFetch(() => new Response('plain text', { status }))
      const provider = createOllamaProvider({ baseUrl: BASE, fetch: fake.fetch })
      expect(await failure(collect(provider.chat(request, never)))).toMatchObject({ code })
    }
  })

  it('maps HTTP 500 {"error":"EOF"} (the Qwen3.5 parser hazard) to a retryable error', async () => {
    const fake = fakeFetch(() => jsonResponse({ error: 'EOF' }, 500))
    const provider = createOllamaProvider({ baseUrl: BASE, fetch: fake.fetch })
    expect(await failure(collect(provider.chat(request, never)))).toMatchObject({
      code: 'internal',
      retryable: true,
      details: { status: 500 },
    })
  })

  it('keeps client errors that are not about the context non-retryable', async () => {
    const fake = fakeFetch(() => jsonResponse({ error: 'bad request' }, 400))
    const provider = createOllamaProvider({ baseUrl: BASE, fetch: fake.fetch })
    expect(await failure(collect(provider.chat(request, never)))).toMatchObject({
      code: 'internal',
      retryable: false,
    })
  })

  it('maps the HTTP 400 context-length message from Ollama 0.40 to context_overflow', async () => {
    const message =
      'the prompt is longer than the context length currently available to the model; ' +
      'shorten the prompt, adjust the context length in settings, or use a model with a longer context length'
    const fake = fakeFetch(() => jsonResponse({ error: message }, 400))
    const provider = createOllamaProvider({ baseUrl: BASE, fetch: fake.fetch })
    expect(await failure(collect(provider.chat(request, never)))).toMatchObject({
      code: 'context_overflow',
      retryable: false,
    })
  })

  it('maps a refused connection to provider_unreachable', async () => {
    const provider = createOllamaProvider({
      baseUrl: BASE,
      fetch: () =>
        Promise.reject(new TypeError('fetch failed', { cause: { code: 'ECONNREFUSED' } })),
    })
    expect(await failure(collect(provider.chat(request, never)))).toMatchObject({
      code: 'provider_unreachable',
      retryable: true,
    })
  })

  it('treats a stream that ends before done as provider_unreachable', async () => {
    const { provider } = chatProvider('{"message":{"content":"half"},"done":false}\n', 8)
    expect(await failure(collect(provider.chat(request, never)))).toMatchObject({
      code: 'provider_unreachable',
    })
  })

  it('rejects malformed and wrongly shaped lines', async () => {
    for (const body of ['not json\n', '{"done":"yes"}\n']) {
      const { provider } = chatProvider(body, 4)
      expect(await failure(collect(provider.chat(request, never)))).toMatchObject({
        code: 'internal',
      })
    }
  })

  it('rejects an empty response body', async () => {
    const fake = fakeFetch(() => new Response(null, { status: 200 }))
    const provider = createOllamaProvider({ baseUrl: BASE, fetch: fake.fetch })
    expect(await failure(collect(provider.chat(request, never)))).toMatchObject({
      code: 'internal',
    })
  })
})

describe('abort and timeouts', () => {
  it('ends with cancelled when aborted mid-stream', async () => {
    const fake = fakeFetch((_url, init) =>
      streamResponse(bytePieces(fixture('ollama-plain.ndjson'), 50), init?.signal, { stall: true }),
    )
    const provider = createOllamaProvider({ baseUrl: BASE, fetch: fake.fetch })
    const controller = new AbortController()
    const seen: unknown[] = []
    const error = await failure(
      (async () => {
        for await (const chunk of provider.chat(request, controller.signal)) {
          seen.push(chunk)
          if (seen.length === 1) controller.abort()
        }
      })(),
    )
    expect(isSirusError(error) && error.code).toBe('cancelled')
  })

  it('ends with cancelled when aborted before the response arrives', async () => {
    const provider = createOllamaProvider({ baseUrl: BASE, fetch: hangingFetch() })
    const controller = new AbortController()
    const pending = failure(collect(provider.chat(request, controller.signal)))
    controller.abort()
    expect(await pending).toMatchObject({ code: 'cancelled' })
  })

  it('times out waiting for the first byte', async () => {
    const provider = createOllamaProvider({
      baseUrl: BASE,
      fetch: hangingFetch(),
      timeouts: { firstTokenMs: 15 },
    })
    expect(await failure(collect(provider.chat(request, never)))).toMatchObject({
      code: 'timeout',
      details: { phase: 'first byte' },
    })
  })

  it('times out when the body stalls between chunks, but not while chunks keep coming', async () => {
    const fake = fakeFetch((_url, init) =>
      streamResponse(bytePieces('{"message":{"content":"a"},"done":false}\n', 10), init?.signal, {
        stall: true,
      }),
    )
    const provider = createOllamaProvider({
      baseUrl: BASE,
      fetch: fake.fetch,
      timeouts: { firstTokenMs: 1000, idleMs: 30 },
    })
    const seen: unknown[] = []
    const error = await failure(
      (async () => {
        for await (const chunk of provider.chat(request, never)) seen.push(chunk)
      })(),
    )
    expect(seen).toEqual([{ type: 'content', delta: 'a' }])
    expect(error).toMatchObject({ code: 'timeout', details: { phase: 'the next chunk' } })
  })

  it('does not count the time a slow consumer holds a chunk against the idle timeout', async () => {
    const lines = [
      '{"message":{"content":"a"},"done":false}\n',
      '{"message":{"content":"b"},"done":false}\n',
      '{"done":true}\n',
    ]
    const pieces = lines.map((line) => new TextEncoder().encode(line))
    const fake = fakeFetch((_url, init) => streamResponse(pieces, init?.signal))
    const provider = createOllamaProvider({
      baseUrl: BASE,
      fetch: fake.fetch,
      timeouts: { firstTokenMs: 30, idleMs: 30 },
    })
    const seen: unknown[] = []
    for await (const chunk of provider.chat(request, never)) {
      seen.push(chunk)
      await new Promise((resolve) => setTimeout(resolve, 80))
    }
    expect(seen.length).toBeGreaterThanOrEqual(3)
  })

  it('allows a slow first byte when firstTokenMs is generous', async () => {
    const fake = fakeFetch((_url, init) =>
      streamResponse(bytePieces('{"done":true}\n', 100), init?.signal, { delayMs: 40 }),
    )
    const provider = createOllamaProvider({
      baseUrl: BASE,
      fetch: fake.fetch,
      timeouts: { firstTokenMs: 2000, idleMs: 1000 },
    })
    expect(await collect(provider.chat(request, never))).toHaveLength(1)
  })

  it('times out a metadata call under connectMs', async () => {
    const provider = createOllamaProvider({
      baseUrl: BASE,
      fetch: hangingFetch(),
      timeouts: { connectMs: 15 },
    })
    expect(await failure(provider.listModels())).toMatchObject({ code: 'timeout' })
  })
})

describe('unloadModel', () => {
  it('asks Ollama to drop exactly the named model, with keep_alive 0 and no prompt', async () => {
    const fake = fakeFetch(() =>
      jsonResponse({ model: 'big:1b', done: true, done_reason: 'unload' }),
    )
    const provider = createOllamaProvider({ baseUrl: BASE, fetch: fake.fetch })
    await provider.unloadModel?.('big:1b')
    expect(fake.calls).toHaveLength(1)
    expect(fake.calls[0]?.url).toBe(`${BASE}/api/generate`)
    expect(fake.calls[0]?.init?.method).toBe('POST')
    expect(JSON.parse(fake.calls[0]?.init?.body as string)).toEqual({
      model: 'big:1b',
      keep_alive: 0,
    })
  })

  it('reports a runtime that refuses', async () => {
    const fake = fakeFetch(() => new Response('boom', { status: 500 }))
    const provider = createOllamaProvider({ baseUrl: BASE, fetch: fake.fetch })
    await expect(provider.unloadModel?.('m')).rejects.toThrow(/500/)
  })

  it('is left out by the other runtimes, which have nothing to unload', async () => {
    const { createOpenAICompatibleProvider } = await import('./openai-provider.js')
    expect('unloadModel' in createOpenAICompatibleProvider({ baseUrl: BASE })).toBe(false)
  })
})

describe('loadModel', () => {
  it('warms exactly the named model: empty prompt, the context and the keep-alive', async () => {
    const fake = fakeFetch(() => jsonResponse({ model: 'qwen:2b', done: true, response: '' }))
    const provider = createOllamaProvider({ baseUrl: BASE, fetch: fake.fetch })
    await provider.loadModel?.({ model: 'qwen:2b', numCtx: 4096, keepAliveSeconds: 1800 })
    expect(fake.calls).toHaveLength(1)
    expect(fake.calls[0]?.url).toBe(`${BASE}/api/generate`)
    expect(JSON.parse(fake.calls[0]?.init?.body as string)).toEqual({
      model: 'qwen:2b',
      prompt: '',
      stream: false,
      keep_alive: 1800,
      options: { num_ctx: 4096 },
    })
  })

  it('never sends keep_alive 0, which would unload instead of load', async () => {
    const fake = fakeFetch(() => jsonResponse({ done: true }))
    const provider = createOllamaProvider({ baseUrl: BASE, fetch: fake.fetch })
    await expect(
      provider.loadModel?.({ model: 'm', numCtx: 2048, keepAliveSeconds: 0 }),
    ).rejects.toThrow(/keep-alive/i)
    expect(fake.calls).toHaveLength(0)
  })

  it.each([100, 2_000_000, 2048.5])(
    'refuses a context of %s tokens before calling',
    async (numCtx) => {
      const fake = fakeFetch(() => jsonResponse({ done: true }))
      const provider = createOllamaProvider({ baseUrl: BASE, fetch: fake.fetch })
      await expect(
        provider.loadModel?.({ model: 'm', numCtx, keepAliveSeconds: 60 }),
      ).rejects.toMatchObject({ code: 'validation' })
      expect(fake.calls).toHaveLength(0)
    },
  )

  it('reports a runtime that runs out of memory', async () => {
    const fake = fakeFetch(
      () => new Response('{"error":"model requires more system memory"}', { status: 500 }),
    )
    const provider = createOllamaProvider({ baseUrl: BASE, fetch: fake.fetch })
    await expect(
      provider.loadModel?.({ model: 'm', numCtx: 2048, keepAliveSeconds: 60 }),
    ).rejects.toMatchObject({ code: 'memory_insufficient' })
  })
})

describe('pullModel', () => {
  const lines = (...items: readonly object[]) =>
    items.map((item) => JSON.stringify(item)).join('\n') + '\n'

  it('streams progress from /api/pull and ends on success', async () => {
    const body = lines(
      { status: 'pulling manifest' },
      { status: 'pulling abc', digest: 'sha256:abc', total: 100, completed: 40 },
      { status: 'pulling abc', digest: 'sha256:abc', total: 100, completed: 100 },
      { status: 'success' },
    )
    const fake = fakeFetch((_url, init) =>
      streamResponse([new TextEncoder().encode(body)], init?.signal),
    )
    const provider = createOllamaProvider({ baseUrl: BASE, fetch: fake.fetch })
    const progress = await collect(provider.pullModel?.('qwen3.5:2b') ?? noPull)
    expect(progress).toEqual([
      { status: 'pulling manifest' },
      { status: 'pulling abc', completedBytes: 40, totalBytes: 100 },
      { status: 'pulling abc', completedBytes: 100, totalBytes: 100 },
      { status: 'success' },
    ])
    expect(fake.calls[0]?.url).toBe(`${BASE}/api/pull`)
    expect(JSON.parse(fake.calls[0]?.init?.body as string)).toEqual({
      model: 'qwen3.5:2b',
      stream: true,
    })
  })

  it('throws a line that carries an error', async () => {
    const body = lines(
      { status: 'pulling manifest' },
      { error: 'pull model manifest: file does not exist' },
    )
    const fake = fakeFetch((_url, init) =>
      streamResponse([new TextEncoder().encode(body)], init?.signal),
    )
    const provider = createOllamaProvider({ baseUrl: BASE, fetch: fake.fetch })
    await expect(collect(provider.pullModel?.('nope:1b') ?? noPull)).rejects.toThrow(
      /does not exist/,
    )
  })
})
