import { describe, expect, it } from 'vitest'
import type { ChatRequest } from '@sirus/contracts'
import { buildOllamaBody } from './ollama-request.js'

const base: ChatRequest = {
  model: 'qwen3.5:4b-q4_K_M',
  messages: [{ role: 'user', content: 'hi' }],
  numCtx: 16384,
}

describe('buildOllamaBody', () => {
  it('always streams and always sends num_ctx', () => {
    expect(buildOllamaBody(base)).toEqual({
      model: 'qwen3.5:4b-q4_K_M',
      messages: [{ role: 'user', content: 'hi' }],
      stream: true,
      options: { num_ctx: 16384 },
    })
  })

  it('maps maxTokens to options.num_predict', () => {
    expect(buildOllamaBody({ ...base, maxTokens: 256 })).toMatchObject({
      options: { num_ctx: 16384, num_predict: 256 },
    })
  })

  it('passes keep_alive, think, format, temperature and seed through', () => {
    const body = buildOllamaBody({
      ...base,
      keepAlive: 86400,
      think: 'low',
      format: { type: 'object', properties: { a: { type: 'string' } } },
      temperature: 0.2,
      seed: 7,
    })
    expect(body).toMatchObject({
      keep_alive: 86400,
      think: 'low',
      format: { type: 'object' },
      options: { num_ctx: 16384, temperature: 0.2, seed: 7 },
    })
    expect(buildOllamaBody({ ...base, format: 'json', think: false })).toMatchObject({
      format: 'json',
      think: false,
    })
  })

  it('maps tools to the function shape and omits an empty tool list', () => {
    const tool = {
      name: 'get_weather',
      description: 'Weather',
      parameters: { type: 'object' as const },
    }
    expect(buildOllamaBody({ ...base, tools: [tool] })).toMatchObject({
      tools: [
        {
          type: 'function',
          function: { name: 'get_weather', description: 'Weather', parameters: { type: 'object' } },
        },
      ],
    })
    expect(buildOllamaBody({ ...base, tools: [] })).not.toHaveProperty('tools')
  })

  it('maps every message role, tool results with tool_name', () => {
    const body = buildOllamaBody({
      ...base,
      messages: [
        { role: 'system', content: 's' },
        { role: 'user', content: 'u', images: ['QUJD'] },
        {
          role: 'assistant',
          content: '',
          thinking: 'hm',
          toolCalls: [{ id: 'call_1', name: 'get_weather', arguments: { city: 'Paris' } }],
        },
        { role: 'assistant', content: 'plain' },
        { role: 'tool', content: '18C', toolCallId: 'call_1', name: 'get_weather' },
      ],
    })
    expect(body.messages).toEqual([
      { role: 'system', content: 's' },
      { role: 'user', content: 'u', images: ['QUJD'] },
      {
        role: 'assistant',
        content: '',
        thinking: 'hm',
        tool_calls: [{ function: { name: 'get_weather', arguments: { city: 'Paris' } } }],
      },
      { role: 'assistant', content: 'plain' },
      { role: 'tool', content: '18C', tool_name: 'get_weather' },
    ])
  })
})
