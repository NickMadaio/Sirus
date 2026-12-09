import { PROBE_TEST_IDS, type ProbeTestId, type ProbeTestResult } from '@sirus/contracts'
import { describe, expect, it } from 'vitest'
import { decideCallMode } from './decide-call-mode.js'

function results(passing: readonly ProbeTestId[], skipped: readonly ProbeTestId[] = []) {
  return Object.fromEntries(
    PROBE_TEST_IDS.map((id): [ProbeTestId, ProbeTestResult] => [
      id,
      {
        id,
        name: id,
        pass: skipped.includes(id) ? null : passing.includes(id),
        measure: {},
        notes: [],
      },
    ]),
  )
}

describe('decideCallMode', () => {
  it.each([
    ['T1, T3 and T5', ['T1', 'T3', 'T5'], 'native'],
    ['all tests', [...PROBE_TEST_IDS], 'native'],
    ['T1 and T3 but not T5, with T6', ['T1', 'T3', 'T6'], 'json'],
    ['T1 and T5 but not T3, with T6 and T7', ['T1', 'T5', 'T6', 'T7'], 'json'],
    ['only T6', ['T6'], 'json'],
    ['T7 but not T6', ['T7', 'T1', 'T3'], 'text'],
    ['nothing useful', ['T0', 'T2'], 'chatOnly'],
  ] as const)('%s gives %s', (_label, passing, expected) => {
    expect(decideCallMode(results(passing))).toBe(expected)
  })

  it('vetoes native when a measured leak rate is above 0, and falls to json', () => {
    const tests = results(['T1', 'T3', 'T5', 'T6'])
    expect(decideCallMode(tests, { nativeLeakRate: 0 })).toBe('native')
    expect(decideCallMode(tests, { nativeLeakRate: 0.04 })).toBe('json')
    expect(decideCallMode(tests)).toBe('native')
  })

  it('needs T6 for json and T7 for text, in that order', () => {
    expect(decideCallMode(results(['T6', 'T7']))).toBe('json')
    expect(decideCallMode(results(['T7']))).toBe('text')
  })

  it('treats skipped and missing tests as failed', () => {
    expect(decideCallMode(results(['T1', 'T3', 'T5'], ['T5']))).toBe('chatOnly')
    expect(decideCallMode({})).toBe('chatOnly')
  })
})
