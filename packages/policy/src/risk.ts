import type { PermissionTier } from '@sirus/contracts'
import type { Zone } from './paths.js'

export const TIER_RANK: Readonly<Record<PermissionTier, number>> = { auto: 0, confirm: 1, deny: 2 }

export function maxTier(a: PermissionTier, b: PermissionTier): PermissionTier {
  return TIER_RANK[a] >= TIER_RANK[b] ? a : b
}

export type EffectKind =
  | 'delete'
  | 'move'
  | 'copy'
  | 'write'
  | 'permissions'
  | 'read-sensitive'
  | 'download'
  | 'network'
  | 'install'
  | 'process'
  | 'system'
  | 'run'

export interface EffectPath {
  readonly path: string
  readonly zone: Zone | 'unknown'
}

/** One thing a command would do. `explain` turns these into card lines. */
export interface Effect {
  readonly kind: EffectKind
  readonly paths: readonly EffectPath[]
  readonly recursive?: boolean
  /** Used instead of the generated line for effects that have no paths. */
  readonly detail?: string
}

/** The verdict on one command (or one finding about it). */
export interface Finding {
  readonly tier: PermissionTier
  /** Plain-English reasons; for `deny` these say why it is blocked. */
  readonly reasons: readonly string[]
  readonly effects: readonly Effect[]
  /** False when no rule may lift this `confirm` to `auto` (unparseable, computed commands). */
  readonly liftable: boolean
  /** Reads credentials or other secrets. */
  readonly sensitive: boolean
  readonly network: boolean
}

export const SAFE: Finding = Object.freeze({
  tier: 'auto',
  reasons: [],
  effects: [],
  liftable: true,
  sensitive: false,
  network: false,
})

export interface FindingOptions {
  readonly effects?: readonly Effect[]
  readonly liftable?: boolean
  readonly sensitive?: boolean
  readonly network?: boolean
}

export function confirmFinding(reason: string, options: FindingOptions = {}): Finding {
  return { ...SAFE, tier: 'confirm', reasons: [reason], ...options }
}

export function denyFinding(reason: string, options: FindingOptions = {}): Finding {
  return { ...SAFE, tier: 'deny', reasons: [reason], liftable: false, ...options }
}

/** Combine findings: the strictest tier wins, everything else accumulates. */
export function mergeFindings(findings: readonly Finding[]): Finding {
  return findings.reduce<Finding>(
    (acc, next) => ({
      tier: maxTier(acc.tier, next.tier),
      reasons: [...acc.reasons, ...next.reasons.filter((r) => !acc.reasons.includes(r))],
      effects: [...acc.effects, ...next.effects],
      liftable: acc.liftable && next.liftable,
      sensitive: acc.sensitive || next.sensitive,
      network: acc.network || next.network,
    }),
    SAFE,
  )
}

/** A finding as it applies to one command text, ready for rules and cards. */
export interface Part extends Finding {
  /** The command as written, with computed parts shown as `$(...)`. */
  readonly text: string
  /** Absolute paths it touches, for path rules. */
  readonly paths: readonly string[]
  /** A confirm rule the user (or their project) wrote asked about this; no permission mode lifts it. */
  readonly askedByRule?: boolean
}
