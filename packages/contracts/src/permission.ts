import { z } from 'zod'
import type { Contract } from './primitives.js'

/** Enforced in code: `deny` never runs, `confirm` asks the user first, `auto` runs. */
export const PermissionTierSchema = z.enum(['auto', 'confirm', 'deny'])

export type PermissionTier = z.infer<typeof PermissionTierSchema>

/** What a tool can touch: nothing, this machine, or the outside world. */
export const SideEffectsSchema = z.enum(['none', 'local', 'external'])

export type SideEffects = z.infer<typeof SideEffectsSchema>

/**
 * How much SIRUS asks first. `ask` asks about everything, `smart` (the default) asks about changes,
 * `edits` also lets changes to the project's files and `remember` run, `plan` blocks every change,
 * and `auto` asks only about what no mode may lift (see `@sirus/policy`).
 */
export const PERMISSION_MODES = ['ask', 'smart', 'edits', 'plan', 'auto'] as const
export const PermissionModeSchema = z.enum(PERMISSION_MODES)

export type PermissionMode = z.infer<typeof PermissionModeSchema>

export const DEFAULT_PERMISSION_MODE: PermissionMode = 'smart'

/** The policy gate's verdict on one tool call. The loop never skips the gate. */
export const PolicyDecisionSchema = z.strictObject({
  action: z.enum(['run', 'ask', 'block']),
  reason: z.string().min(1),
  /** Short plain-English lines for the approval card. */
  lines: z.array(z.string()).optional(),
  /** On an `ask`: the modes that would have run this call, so the card can offer them. */
  runsIn: z.array(PermissionModeSchema).optional(),
})

export type PolicyDecision = Contract<typeof PolicyDecisionSchema>

const TIER_DECISIONS: Readonly<Record<PermissionTier, PolicyDecision>> = Object.freeze({
  auto: Object.freeze({ action: 'run', reason: 'tool tier is auto' }),
  confirm: Object.freeze({ action: 'ask', reason: 'tool tier is confirm' }),
  deny: Object.freeze({ action: 'block', reason: 'tool tier is deny' }),
})

/** The decision a tool's own tier implies, before any layered policy rules. */
export function tierDecision(tier: PermissionTier): PolicyDecision {
  return TIER_DECISIONS[tier]
}
