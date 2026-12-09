import { describe, expect, it } from 'vitest'
import { TRACE_KINDS, TraceRecordSchema, createMemoryTraceSink, nullTraceSink } from './trace.js'

const record = {
  ts: '2026-12-09T10:00:00.000Z',
  turnId: 'turn_1',
  kind: 'model.request',
  data: { model: 'example:9b', callMode: 'native', promptTokens: 819 },
} as const

describe('TraceRecordSchema', () => {
  it('accepts a JSONL record', () => {
    expect(TraceRecordSchema.parse(record)).toEqual(record)
  })

  it.each([
    ['unknown kind', { kind: 'misc' }],
    ['non-object data', { data: 'text' }],
    ['empty turnId', { turnId: '' }],
  ])('rejects %s', (_label, patch) => {
    expect(TraceRecordSchema.safeParse({ ...record, ...patch }).success).toBe(false)
  })

  it('covers what every turn must trace', () => {
    expect(TRACE_KINDS).toEqual(
      expect.arrayContaining([
        'model.request',
        'model.response',
        'tool.call',
        'tool.result',
        'repair',
        'validation',
        'policy',
        'guard',
        'error',
      ]),
    )
  })
})

describe('createMemoryTraceSink', () => {
  it('keeps records in write order and returns copies', async () => {
    const sink = createMemoryTraceSink()
    sink.write(record)
    sink.write({ ...record, kind: 'model.response' })
    await sink.flush()
    const first = sink.records()
    expect(first.map((r) => r.kind)).toEqual(['model.request', 'model.response'])
    sink.write({ ...record, kind: 'error' })
    expect(first).toHaveLength(2)
    expect(sink.records()).toHaveLength(3)
  })
})

describe('nullTraceSink', () => {
  it('accepts and discards records', async () => {
    expect(() => {
      nullTraceSink.write(record)
    }).not.toThrow()
    await expect(nullTraceSink.flush()).resolves.toBeUndefined()
  })
})
