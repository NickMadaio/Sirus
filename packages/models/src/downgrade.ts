import {
  DOWNGRADE_MAX_HTTP_5XX_RATE,
  DOWNGRADE_MAX_LEAK_RATE,
  DOWNGRADE_MIN_VALID_AFTER_REPAIR,
  DOWNGRADE_WINDOW_CALLS,
} from './thresholds.js'

/** What happened on one model call, as the loop saw it. */
export interface CallRecord {
  /** The call was usable, either as sent or after repair. */
  readonly validAfterRepair: boolean
  /** The runtime answered with an HTTP 5xx. */
  readonly http5xx: boolean
  /** A tool call was written into the text instead of the structured field. */
  readonly leaked: boolean
}

const share = (window: readonly CallRecord[], pick: (call: CallRecord) => boolean): number =>
  window.filter(pick).length / window.length

/**
 * S1 section 6 rule 5 (M0 spike S1 Part A, provisional pending Part B): drop one
 * call mode when, over the last 50 calls, valid-after-repair is below 90%, or
 * HTTP 5xx is above 2%, or leaks are above 5%. Fewer than 50 calls is too little
 * evidence, so it never downgrades. Pure: it reads `window`, which is not changed.
 */
export function shouldDowngrade(window: readonly CallRecord[]): boolean {
  if (window.length < DOWNGRADE_WINDOW_CALLS) return false
  const recent = window.slice(-DOWNGRADE_WINDOW_CALLS)
  return (
    share(recent, (call) => call.validAfterRepair) < DOWNGRADE_MIN_VALID_AFTER_REPAIR ||
    share(recent, (call) => call.http5xx) > DOWNGRADE_MAX_HTTP_5XX_RATE ||
    share(recent, (call) => call.leaked) > DOWNGRADE_MAX_LEAK_RATE
  )
}
