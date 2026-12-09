import type { CallMode, ProbeTestId, ProbeTestResult } from '@sirus/contracts'
import { NATIVE_MAX_LEAK_RATE } from './thresholds.js'

type TestResults = Readonly<Partial<Record<ProbeTestId, ProbeTestResult>>>

const passed = (tests: TestResults, id: ProbeTestId): boolean => tests[id]?.pass === true

export interface DecideOptions {
  /**
   * The native leak rate measured on a task suite, when there is one. Anything
   * above `NATIVE_MAX_LEAK_RATE` rules native out. Omitted: not measured, no veto.
   */
  readonly nativeLeakRate?: number
}

/**
 * The S1 section 6 rule (M0 spike S1 Part A, provisional pending Part B):
 * 1. native if T1, T3 and T5 pass (T5 fails only on a dependent call fired in the
 *    same message or a wrong second call; skipping a trivial tool is not a fail)
 *    and any measured native leak rate is 0;
 * 2. else json if T6 passes with `think:false` (5 of 5);
 * 3. else text if T7 passes (4 of 5);
 * 4. else chatOnly.
 * A skipped or missing test counts as a fail.
 */
export function decideCallMode(tests: TestResults, options: DecideOptions = {}): CallMode {
  const leaks = (options.nativeLeakRate ?? 0) > NATIVE_MAX_LEAK_RATE
  if (!leaks && passed(tests, 'T1') && passed(tests, 'T3') && passed(tests, 'T5')) return 'native'
  if (passed(tests, 'T6')) return 'json'
  if (passed(tests, 'T7')) return 'text'
  return 'chatOnly'
}
