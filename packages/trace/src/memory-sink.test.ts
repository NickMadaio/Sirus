import { describe, expect, it } from 'vitest'
import { createRedactingMemorySink } from './memory-sink.js'
import { record } from './test-support.js'

describe('createRedactingMemorySink', () => {
  it('keeps records in order, frozen, and redacted', async () => {
    const sink = createRedactingMemorySink()
    sink.write(record('t1', { n: 1 }))
    const before = sink.records()
    sink.write(record('t1', { password: 'x' }))
    await sink.flush()
    expect(before).toHaveLength(1)
    expect(sink.records().map((r) => r.data)).toEqual([{ n: 1 }, { password: '[REDACTED]' }])
    expect(Object.isFrozen(sink.records())).toBe(true)
  })
})
