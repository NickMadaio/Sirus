import { z } from 'zod'

/** Size tier: small (about 3-9B), standard (about 20-32B), large (31B+ dense or very large MoE). */
export const MODEL_TIERS = ['small', 'standard', 'large'] as const

export const ModelTierSchema = z.enum(MODEL_TIERS)

export type ModelTier = z.infer<typeof ModelTierSchema>

export interface TierDefaults {
  /** Context window sent by default, in tokens. */
  readonly numCtx: number
  /** Opt-in long mode, only after a memory check. */
  readonly longNumCtx: number
  /** Steps a skill may take before the loop stops with `step_cap`. */
  readonly stepCap: number
}

const KIB = 1024

/** Per-tier defaults. A profile's measured `recommendedNumCtx` can lower `numCtx`. */
export const TIER_DEFAULTS: Readonly<Record<ModelTier, TierDefaults>> = Object.freeze({
  small: Object.freeze({ numCtx: 32 * KIB, longNumCtx: 128 * KIB, stepCap: 15 }),
  standard: Object.freeze({ numCtx: 64 * KIB, longNumCtx: 128 * KIB, stepCap: 25 }),
  large: Object.freeze({ numCtx: 32 * KIB, longNumCtx: 64 * KIB, stepCap: 40 }),
})

/** Agent skills always get at least this much context. */
export const MIN_AGENT_NUM_CTX = 32 * KIB

/** Compaction starts once the prompt fills this share of the window. */
export const COMPACTION_THRESHOLD = 0.7
