import { type ModelTier, TIER_DEFAULTS } from '@sirus/contracts'

/**
 * The context window to send for a tier (Docs/05 §1). `longMode` is the
 * opt-in long window, which callers should only choose after a memory check.
 * Reuses the contract's `TIER_DEFAULTS`, so there is one source of truth.
 */
export function contextFor(tier: ModelTier, longMode = false): number {
  const defaults = TIER_DEFAULTS[tier]
  return longMode ? defaults.longNumCtx : defaults.numCtx
}
