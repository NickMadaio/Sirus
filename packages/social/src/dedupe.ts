import { jaccard, shingles } from './terms.js'
import type { ScoredItem } from './types.js'
import { canonicalUrl } from './urls.js'

export const NEAR_DUPLICATE_THRESHOLD = 0.7

/**
 * Drop repeats from a best-first list. Within one source, an item is a repeat when its discussion
 * URL canonicalises to one already kept, or its title is a near-duplicate (Jaccard over word
 * shingles). Across sources the same story is kept on purpose: clustering joins them, and the
 * cluster shows it spans platforms.
 */
export function dedupeScored(ranked: readonly ScoredItem[]): readonly ScoredItem[] {
  const kept: {
    readonly scored: ScoredItem
    readonly key: string
    readonly grams: ReadonlySet<string>
  }[] = []
  for (const scored of ranked) {
    const { item } = scored
    const key = canonicalUrl(item.threadUrl)
    const grams = shingles(item.title)
    const repeat = kept.some(
      (k) =>
        k.scored.item.source === item.source &&
        (k.key === key || jaccard(k.grams, grams) >= NEAR_DUPLICATE_THRESHOLD),
    )
    if (!repeat) kept.push({ scored, key, grams })
  }
  return kept.map((k) => k.scored)
}
