import { describe, expect, it } from 'vitest'
import { collect } from './fake-fetch.testing.js'
import { createOllamaProvider } from './ollama-provider.js'

/**
 * Optional live check against a local Ollama. Skipped unless SIRUS_LIVE=1.
 * Safety: Ollama may be shared with another app, so this only ever uses the
 * two models that are already loaded, at the context they were loaded with,
 * with keep_alive 24h. It never unloads, pulls or deletes anything.
 */
const LIVE = process.env.SIRUS_LIVE === '1'
const MODEL = 'qwen3.5:4b-q4_K_M'
const NUM_CTX = 16384
const KEEP_ALIVE_SECONDS = 24 * 60 * 60

describe.skipIf(!LIVE)('ollama live', () => {
  const provider = createOllamaProvider({ baseUrl: 'http://127.0.0.1:11434' })
  const signal = new AbortController().signal

  it('lists, shows and chats without changing what is loaded', async () => {
    const loadedBefore = (await provider.loadedModels(signal)).map((model) => model.name)
    expect(loadedBefore).toContain(MODEL)
    expect((await provider.listModels(signal)).map((model) => model.name)).toContain(MODEL)
    expect((await provider.showModel(MODEL, signal)).maxContext).toBeGreaterThan(0)

    const chunks = await collect(
      provider.chat(
        {
          model: MODEL,
          messages: [{ role: 'user', content: 'Reply with the single word: ok' }],
          numCtx: NUM_CTX,
          keepAlive: KEEP_ALIVE_SECONDS,
          think: false,
          temperature: 0,
          seed: 1,
        },
        signal,
      ),
    )
    expect(chunks.at(-1)?.type).toBe('done')
    expect(chunks.some((chunk) => chunk.type === 'content')).toBe(true)
    // Nothing that was loaded may have been evicted (another app may load more meanwhile).
    const loadedAfter = (await provider.loadedModels(signal)).map((model) => model.name)
    expect(loadedAfter).toEqual(expect.arrayContaining(loadedBefore))
  }, 120_000)
})
