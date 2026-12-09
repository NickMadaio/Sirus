import { describe, expect, it } from 'vitest'
import { PROBE_TEST_IDS, ProbeTestResultSchema } from './probe-result.js'

const result = {
  id: 'T1',
  name: 'native single call',
  pass: true,
  measure: { runs: [{ ok: true }], testSec: 18.7 },
  notes: [],
}

describe('PROBE_TEST_IDS', () => {
  it('lists T0 to T10', () => {
    expect(PROBE_TEST_IDS).toEqual([
      'T0',
      'T1',
      'T2',
      'T3',
      'T4',
      'T5',
      'T6',
      'T7',
      'T8',
      'T9',
      'T10',
    ])
  })
})

describe('ProbeTestResultSchema', () => {
  it('accepts a result with free-form measurements', () => {
    expect(ProbeTestResultSchema.parse(result)).toEqual(result)
  })

  it('accepts pass: null for a skipped test', () => {
    expect(ProbeTestResultSchema.parse({ ...result, id: 'T10', pass: null }).pass).toBeNull()
  })

  it.each([
    ['unknown id', { id: 'T11' }],
    ['missing pass', { pass: undefined }],
    ['non-object measure', { measure: 3 }],
  ])('rejects %s', (_label, patch) => {
    expect(ProbeTestResultSchema.safeParse({ ...result, ...patch }).success).toBe(false)
  })
})
