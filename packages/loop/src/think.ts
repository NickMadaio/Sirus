import type { CallMode, ModelProfile, Think } from '@sirus/contracts'

/**
 * What `think` to send, or `undefined` for none. Thinking is off by default in
 * every mode: in the M0 spike it never changed task success or call validity,
 * while a small model left to think spent minutes on a five-word reply (and in
 * JSON mode could burn the whole budget, S1 section 4.4). `think` goes only to
 * models known to take it (S1 section 5, item 11), since others can reject the
 * field. A model that cannot switch thinking off but takes levels gets `low`.
 * The mode stays a parameter so a later per-skill policy can opt back in.
 */
export function thinkFor(
  _mode: CallMode,
  profile: Pick<ModelProfile, 'thinking' | 'thinkLevels'>,
): Think | undefined {
  if (profile.thinking === 'optional') return false
  if (profile.thinking === 'forced' && profile.thinkLevels.includes('low')) return 'low'
  return undefined
}
