import { LOOP_LIMITS } from '@sirus/contracts'

/** How many times each identical call (tool + canonical arguments) has been made this turn. */
export type CallCounts = ReadonlyMap<string, number>

export type GuardLevel = 'ok' | 'warn' | 'stop'

/** JSON with object keys sorted, so equal arguments always give the same text. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${(value as unknown[]).map(canonicalJson).join(',')}]`
  if (typeof value === 'object' && value !== null) {
    const entries = Object.entries(value).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`
  }
  return value === undefined ? 'null' : JSON.stringify(value)
}

export const callKey = (name: string, args: unknown): string => `${name}:${canonicalJson(args)}`

export interface GuardResult {
  readonly counts: CallCounts
  readonly level: GuardLevel
}

/**
 * Count one more call. Warn on the second identical call and stop on the
 * third (thresholds from `LOOP_LIMITS`). Returns new counts; the old ones are untouched.
 */
export function recordCall(counts: CallCounts, key: string): GuardResult {
  const seen = (counts.get(key) ?? 0) + 1
  const next = new Map([...counts, [key, seen]])
  if (seen >= LOOP_LIMITS.identicalCallStopAt) return { counts: next, level: 'stop' }
  if (seen >= LOOP_LIMITS.identicalCallWarnAt) return { counts: next, level: 'warn' }
  return { counts: next, level: 'ok' }
}

export const REPEAT_WARNING =
  'Warning: you already made this exact call. Repeating it will not give a different result. ' +
  'Use what you have, try a different approach, or give your answer.'
