import type { PermissionTier } from '@sirus/contracts'
import type { Effect, EffectPath, Part } from './risk.js'

/** What the card needs from a decision: the tier, the parts it came from, the reasons. */
export interface Explainable {
  readonly tier: PermissionTier
  readonly parts: readonly Pick<Part, 'tier' | 'reasons' | 'effects'>[]
  readonly reasons: readonly string[]
}

const MAX_LINES = 8

const VERB: Readonly<Record<string, string>> = {
  delete: 'Deletes',
  move: 'Moves',
  copy: 'Copies files into',
  write: 'Writes to',
  permissions: 'Changes permissions on',
  download: 'Saves downloads to',
}

function scopeOf(paths: readonly EffectPath[]): string {
  const zones = new Set(paths.map((p) => p.zone))
  if (zones.size === 1) {
    const only = [...zones][0]
    if (only === 'workspace') return 'in this project'
    if (only === 'elsewhere') return 'outside this project'
    if (only === 'protected') return 'in a protected location'
    return 'at a location SIRUS cannot work out'
  }
  return zones.has('protected')
    ? 'including protected locations'
    : 'including places outside this project'
}

function plural(count: number, one: string, many: string): string {
  return `${String(count)} ${count === 1 ? one : many}`
}

function pathLine(effect: Effect): string {
  const verb = VERB[effect.kind] ?? 'Changes'
  const count = effect.paths.length
  const scope = scopeOf(effect.paths)
  if (effect.kind === 'delete' && effect.recursive === true) {
    return `${verb} ${plural(count, 'folder', 'folders')} and everything inside ${scope}`
  }
  const noun =
    effect.kind === 'copy' ? plural(count, 'place', 'places') : plural(count, 'file', 'files')
  return `${verb} ${noun} ${scope}`
}

export function effectLine(effect: Effect): string | undefined {
  if (effect.detail !== undefined) return effect.detail
  return effect.paths.length > 0 ? pathLine(effect) : undefined
}

/** Short plain-English lines for the approval card, strictest first. */
export function explain(decision: Explainable): readonly string[] {
  const flagged = decision.parts.filter((part) => part.tier !== 'auto')
  const lines = flagged.flatMap((part) => {
    const effects = part.effects
      .map(effectLine)
      .filter((line): line is string => line !== undefined)
    if (part.tier === 'deny') return [...part.reasons, ...effects]
    return effects.length > 0 ? effects : part.reasons
  })
  const unique = [...new Set([...lines, ...decision.reasons])]
  return unique.slice(0, MAX_LINES)
}
