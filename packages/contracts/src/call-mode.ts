import { z } from 'zod'

/**
 * How SIRUS gets tool calls out of a model, from most to least capable:
 * `native` passes `tools`; `json` constrains output with `format`; `text`
 * uses SIRUS's own text protocol; `chatOnly` offers no tools at all.
 */
export const CALL_MODES = ['native', 'json', 'text', 'chatOnly'] as const

export const CallModeSchema = z.enum(CALL_MODES)

export type CallMode = z.infer<typeof CallModeSchema>

/** The next mode down, used when a model's failure rate crosses its threshold. */
export function lowerCallMode(mode: CallMode): CallMode | undefined {
  return CALL_MODES[CALL_MODES.indexOf(mode) + 1]
}

/** Whether `mode` is at least as capable as a skill's `minimum`. */
export function meetsCallMode(mode: CallMode, minimum: CallMode): boolean {
  return CALL_MODES.indexOf(mode) <= CALL_MODES.indexOf(minimum)
}
