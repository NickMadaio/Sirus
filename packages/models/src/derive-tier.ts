import type { CallMode, ModelTier } from '@sirus/contracts'

const GIB = 1024 ** 3

/** Provisional: below this many billion parameters a model is `small`. */
export const SMALL_BELOW_B = 12
/** Provisional: from this many billion parameters (dense) a model is `large`. */
export const LARGE_FROM_B = 31
/** Fallback when no parameter count is known: on-disk size (a 9B model at Q4 is about 6.6 GB). */
export const SMALL_BELOW_BYTES = 8 * GIB
export const LARGE_FROM_BYTES = 21 * GIB

/** Reads "9B", "4.0B", "30.5B", "7B-instruct" or "270M" as billions; undefined if it cannot. */
export function parseParameterBillions(text: string | undefined): number | undefined {
  const match = /(\d+(?:\.\d+)?)\s*([KMBT])/i.exec(text ?? '')
  if (!match) return undefined
  const value = Number(match[1])
  const unit = (match[2] ?? '').toUpperCase()
  const scale = { K: 1e-6, M: 1e-3, B: 1, T: 1000 }[unit] ?? 1
  return value * scale
}

export interface SizeFacts {
  readonly parameterSize?: string | undefined
  readonly sizeBytes: number
}

/** Size tier from the parameter count, or from the file size if the count is unknown. */
export function deriveTier(facts: SizeFacts): ModelTier {
  const billions = parseParameterBillions(facts.parameterSize)
  if (billions !== undefined) {
    if (billions < SMALL_BELOW_B) return 'small'
    return billions >= LARGE_FROM_B ? 'large' : 'standard'
  }
  if (facts.sizeBytes < SMALL_BELOW_BYTES) return 'small'
  return facts.sizeBytes >= LARGE_FROM_BYTES ? 'large' : 'standard'
}

export interface ToolBudgetFacts {
  readonly callMode: CallMode
  readonly tier: ModelTier
  readonly argAccuracy: number
  readonly callRestraint: boolean
  readonly sequentialOk: boolean
  readonly parallelCalls: 'none' | 'sequentialOnly' | 'parallel'
}

/** Provisional budgets (R1 recommendation 6): weak 3-5 tools, strong up to about 15. */
const BUDGETS = {
  chatOnly: 1,
  text: 3,
  json: 5,
  nativeWeak: 5,
  native: 8,
  nativeStrong: 15,
} as const
const SMALL_TIER_CAP = 8

/** How many tools to show at once. Fewer for weaker modes, small models and sloppy arguments. */
export function deriveToolBudget(facts: ToolBudgetFacts): number {
  if (facts.callMode !== 'native') return BUDGETS[facts.callMode]
  const weak = facts.argAccuracy < 0.8 || !facts.callRestraint
  const strong =
    facts.argAccuracy >= 0.95 && facts.sequentialOk && facts.parallelCalls === 'parallel'
  const base = weak ? BUDGETS.nativeWeak : strong ? BUDGETS.nativeStrong : BUDGETS.native
  return facts.tier === 'small' ? Math.min(base, SMALL_TIER_CAP) : base
}

/** Provisional: context sizes a profile may recommend. */
const RECOMMEND_STEPS = [131072, 65536, 32768, 16384, 8192] as const
/** A step is proven if the largest good prompt reached this share of it. */
const PROVEN_SHARE = 0.85
const MIN_CTX = 1024
const CTX_GRAIN = 1024

export interface ContextFacts {
  readonly maxUsefulCtx: number
  readonly recommendedNumCtx: number
  readonly measured: boolean
}

/**
 * Turn T9's largest good prompt into `maxUsefulCtx` and a round
 * `recommendedNumCtx`, never above the `numCtx` the probe ran with. If T9
 * found nothing useful, fall back to the minimum and say so via `measured`.
 */
export function deriveContext(measuredTokens: number, probedNumCtx: number): ContextFacts {
  if (measuredTokens <= 0)
    return { maxUsefulCtx: MIN_CTX, recommendedNumCtx: MIN_CTX, measured: false }
  const maxUsefulCtx = Math.floor(measuredTokens)
  const proven = RECOMMEND_STEPS.find(
    (step) => step <= probedNumCtx && maxUsefulCtx >= step * PROVEN_SHARE,
  )
  const rounded = Math.max(MIN_CTX, Math.floor(maxUsefulCtx / CTX_GRAIN) * CTX_GRAIN)
  return { maxUsefulCtx, recommendedNumCtx: proven ?? rounded, measured: true }
}
