import type { CallMode, ProbeTestId, ProbeTestResult } from '@sirus/contracts'

type TestResults = Readonly<Partial<Record<ProbeTestId, ProbeTestResult>>>

const passed = (tests: TestResults, id: ProbeTestId): boolean => tests[id]?.pass === true

/**
 * R1 section 6: native if T1, T3 and T5 pass; else json if T6 passes; else
 * text if T7 passes; else chatOnly. A skipped or missing test counts as a fail.
 */
export function decideCallMode(tests: TestResults): CallMode {
  if (passed(tests, 'T1') && passed(tests, 'T3') && passed(tests, 'T5')) return 'native'
  if (passed(tests, 'T6')) return 'json'
  if (passed(tests, 'T7')) return 'text'
  return 'chatOnly'
}
