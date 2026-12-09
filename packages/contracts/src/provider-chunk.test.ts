import { describe, expect, it } from 'vitest'
import { DONE_REASONS, ProviderChunkSchema } from './provider-chunk.js'

const stats = {
  loadDurationMs: 12,
  promptTokens: 819,
  evalTokens: 128,
  totalDurationMs: 10800,
  doneReason: 'stop',
}

describe('ProviderChunkSchema', () => {
  it.each([
    { type: 'content', delta: 'Hel' },
    { type: 'thinking', delta: 'Let me' },
    {
      type: 'toolCalls',
      calls: [{ id: 'call_1', name: 'get_weather', arguments: { city: 'Paris' } }],
    },
    { type: 'done', stats },
    {
      type: 'done',
      stats: { ...stats, evalDurationMs: 8366, promptEvalDurationMs: 2121, doneReason: 'length' },
    },
  ])('accepts a $type chunk', (chunk) => {
    expect(ProviderChunkSchema.parse(chunk)).toEqual(chunk)
  })

  it.each([
    ['unknown type', { type: 'usage' }],
    ['empty toolCalls', { type: 'toolCalls', calls: [] }],
    ['negative tokens', { type: 'done', stats: { ...stats, evalTokens: -1 } }],
    ['unknown doneReason', { type: 'done', stats: { ...stats, doneReason: 'eof' } }],
    ['missing stats field', { type: 'done', stats: { ...stats, promptTokens: undefined } }],
  ])('rejects %s', (_label, chunk) => {
    expect(ProviderChunkSchema.safeParse(chunk).success).toBe(false)
  })

  it('normalises done reasons to a closed set', () => {
    expect(DONE_REASONS).toEqual(['stop', 'length', 'tool_calls', 'load', 'unload', 'other'])
  })
})
