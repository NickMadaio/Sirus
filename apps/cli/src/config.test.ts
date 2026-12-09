import { describe, expect, it } from 'vitest'
import { CliFailure } from './cli-failure.js'
import { createProviderFor, normalizeOllamaHost, resolveRuntime } from './config.js'

describe('normalizeOllamaHost', () => {
  it.each([
    ['localhost', 'http://localhost:11434'],
    ['10.0.0.5:9000', 'http://10.0.0.5:9000'],
    ['0.0.0.0', 'http://127.0.0.1:11434'],
    ['https://example.test', 'https://example.test'],
    ['http://box:1234/', 'http://box:1234'],
  ])('%s -> %s', (input, expected) => {
    expect(normalizeOllamaHost(input)).toBe(expected)
  })
})

describe('resolveRuntime', () => {
  it('defaults to local Ollama', () => {
    expect(resolveRuntime({}, {})).toEqual({ kind: 'ollama', baseUrl: 'http://127.0.0.1:11434' })
  })

  it('reads OLLAMA_HOST, ignoring an empty one', () => {
    expect(resolveRuntime({}, { OLLAMA_HOST: 'gpu-box' }).baseUrl).toBe('http://gpu-box:11434')
    expect(resolveRuntime({}, { OLLAMA_HOST: '' }).baseUrl).toBe('http://127.0.0.1:11434')
  })

  it('prefers --base-url over OLLAMA_HOST', () => {
    const config = resolveRuntime({ baseUrl: 'http://other:1' }, { OLLAMA_HOST: 'gpu-box' })
    expect(config.baseUrl).toBe('http://other:1')
  })

  it('takes an OpenAI-compatible server by URL', () => {
    expect(resolveRuntime({ runtime: 'openai', baseUrl: 'http://127.0.0.1:8080' }, {})).toEqual({
      kind: 'openai',
      baseUrl: 'http://127.0.0.1:8080',
    })
  })

  it('needs a URL for openai, and rejects unknown runtimes and bad URLs', () => {
    expect(() => resolveRuntime({ runtime: 'openai' }, {})).toThrow(CliFailure)
    expect(() => resolveRuntime({ runtime: 'nope' }, {})).toThrow(/runtime/)
    expect(() => resolveRuntime({ baseUrl: 'ftp://x' }, {})).toThrow(/baseUrl/)
  })
})

describe('createProviderFor', () => {
  it('builds the matching adapter', () => {
    const fetchFn = () => Promise.reject(new Error('unused'))
    expect(createProviderFor({ kind: 'ollama', baseUrl: 'http://a' }, fetchFn).kind).toBe('ollama')
    expect(createProviderFor({ kind: 'openai', baseUrl: 'http://a' }, fetchFn).kind).toBe(
      'openai-compatible',
    )
  })
})
