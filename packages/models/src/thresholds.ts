/**
 * Thresholds and pass bars for the call-mode decision and the runtime downgrade.
 * Source: M0 spike S1 Part A (Docs/spikes/S1-toolcalling.md section 6), provisional
 * pending Part B. Two saturated data points make these floors, not calibrated cut-offs.
 */

/** Cases in T6 and T7; the spike's pass bars are counted out of this many. */
export const MODE_TEST_CASES = 5

/** T6 (json mode with `think:false`) must pass every case: 5 of 5. */
export const JSON_MODE_MIN_PASSES = MODE_TEST_CASES

/** T7 (text protocol) must pass this many of its 5 cases. */
export const TEXT_MODE_MIN_PASSES = 4

/** Native mode needs a measured leak rate on the task suite of exactly this (0). */
export const NATIVE_MAX_LEAK_RATE = 0

/** Runtime downgrade: how many recent calls the window covers. */
export const DOWNGRADE_WINDOW_CALLS = 50

/** Runtime downgrade: valid-after-repair below this share of the window drops a mode. */
export const DOWNGRADE_MIN_VALID_AFTER_REPAIR = 0.9

/** Runtime downgrade: HTTP 5xx above this share of the window drops a mode. */
export const DOWNGRADE_MAX_HTTP_5XX_RATE = 0.02

/** Runtime downgrade: leaked calls above this share of the window drop a mode. */
export const DOWNGRADE_MAX_LEAK_RATE = 0.05
