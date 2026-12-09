import { MAX_DIFF_CHARS } from '@sirus/contracts'

/** Room kept for the closing line that says how much was cut. */
const NOTICE_RESERVE = 80

const plural = (count: number): string => (count === 1 ? 'line' : 'lines')

/**
 * A diff that fits a card. One that fits is returned as is. A longer one is cut at a line, and
 * ends with a visible "N more lines not shown" line, so the user knows the card is not the whole
 * change. Never longer than `max`.
 */
export function capDiff(diff: string, max: number = MAX_DIFF_CHARS): string {
  if (diff.length <= max) return diff
  const lines = diff.split('\n')
  const budget = max - NOTICE_RESERVE
  let used = 0
  let kept = 0
  for (const line of lines) {
    const next = used + line.length + 1
    if (next > budget) break
    used = next
    kept += 1
  }
  if (kept === 0) {
    return `${diff.slice(0, budget)}\n… the rest of this very long line is not shown`
  }
  const hidden = lines.length - kept
  return `${lines.slice(0, kept).join('\n')}\n… ${String(hidden)} more ${plural(hidden)} not shown`
}
