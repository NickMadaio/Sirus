import { describe, expect, it } from 'vitest'
import { ChatRequestSchema } from './chat-request.js'

const base = {
  model: 'qwen3.5:9b',
  messages: [{ role: 'user', content: 'hi' }],
  numCtx: 32768,
}

describe('ChatRequestSchema', () => {
  it('accepts the minimal request', () => {
    expect(ChatRequestSchema.parse(base)).toEqual(base)
  })

  it('accepts every optional field', () => {
    const request = {
      ...base,
      tools: [{ name: 'add', description: 'Add two numbers.', parameters: { type: 'object' } }],
      format: { type: 'object', properties: { final: { type: 'string' } } },
      think: false,
      keepAlive: -1,
      temperature: 0,
      seed: 42,
    }
    expect(ChatRequestSchema.parse(request)).toEqual(request)
  })

  it('accepts format "json"', () => {
    expect(ChatRequestSchema.parse({ ...base, format: 'json' }).format).toBe('json')
  })

  it.each([true, false, 'low', 'medium', 'high'] as const)('accepts think %s', (think) => {
    expect(ChatRequestSchema.parse({ ...base, think }).think).toBe(think)
  })

  it.each([
    ['missing numCtx', { numCtx: undefined }],
    ['zero numCtx', { numCtx: 0 }],
    ['fractional numCtx', { numCtx: 1.5 }],
    ['empty messages', { messages: [] }],
    ['empty model', { model: '' }],
    ['bad format string', { format: 'yaml' }],
    ['non-object format schema', { format: { type: 'array' } }],
    ['bad think level', { think: 'max' }],
    ['keepAlive below -1', { keepAlive: -2 }],
    ['temperature above 2', { temperature: 2.5 }],
    ['fractional seed', { seed: 0.5 }],
    ['zero maxTokens', { maxTokens: 0 }],
    ['fractional maxTokens', { maxTokens: 1.5 }],
    ['unknown key', { stream: true }],
  ])('rejects %s', (_label, patch) => {
    expect(ChatRequestSchema.safeParse({ ...base, ...patch }).success).toBe(false)
  })
})
