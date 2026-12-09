import type { TurnEventOf } from './turn-event.js'

/** One plain line for a `context.compacted` event, for every surface to show the same way. */
export function compactionNote(event: TurnEventOf<'context.compacted'>): string {
  const size = `${String(event.tokensBefore)} → ${String(event.tokensAfter)} of ${String(event.numCtx)} tokens`
  const parts = [
    ...(event.turnsFrom !== undefined && event.turnsTo !== undefined
      ? [`turns ${String(event.turnsFrom)}–${String(event.turnsTo)} summarized`]
      : []),
    ...(event.condensedToolOutputs > 0
      ? [`${String(event.condensedToolOutputs)} old tool outputs condensed`]
      : []),
  ]
  return `Context compacted: ${parts.join(', ')} (${size}).`
}
