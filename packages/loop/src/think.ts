import type { CallMode, ModelProfile, Think } from '@sirus/contracts'

/**
 * What `think` to send, or `undefined` for none. JSON mode always turns thinking
 * off (S1 section 4.4: with `format`, small models can spend the whole budget
 * thinking). `think` goes only to models the probe found able to take it
 * (S1 section 5, item 11), since other models can reject the field. A model that
 * cannot switch thinking off but takes levels gets `low`, the least it allows.
 */
export function thinkFor(
  mode: CallMode,
  profile: Pick<ModelProfile, 'thinking' | 'thinkLevels'>,
): Think | undefined {
  if (mode !== 'json') return undefined
  if (profile.thinking === 'optional') return false
  if (profile.thinking === 'forced' && profile.thinkLevels.includes('low')) return 'low'
  return undefined
}
