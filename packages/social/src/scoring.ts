import { terms } from './terms.js'
import type { ScoredItem, SocialItem, SourceId } from './types.js'

/**
 * Ranking in the spirit of `last30days-skill` (MIT, github.com/mvanhorn/last30days-skill):
 * engagement, relevance and freshness combined. Re-implemented here from its public description,
 * not copied; the constants are ours.
 */
const HALF_LIFE_DAYS = 14
const DAY_MS = 86_400_000
/** The raw engagement at which a source's item counts as "very popular" (log scale). */
const ENGAGEMENT_REFERENCE: Readonly<Record<SourceId, number>> = {
  hn: 500,
  reddit: 1000,
  youtube: 100_000,
  x: 1000,
}
/** Engagement for an item with no numbers (RSS, search snippets): a little, not nothing. */
const UNKNOWN_ENGAGEMENT = 0.2
const UNKNOWN_RECENCY = 0.4

/** 0..1 from points, comments and views, on a log scale relative to the source. */
export function engagementOf(item: SocialItem): number {
  if (item.score === undefined && item.comments === undefined) return UNKNOWN_ENGAGEMENT
  const raw =
    item.source === 'youtube' ? (item.score ?? 0) : (item.score ?? 0) + 2 * (item.comments ?? 0)
  return Math.min(1, Math.log1p(Math.max(0, raw)) / Math.log1p(ENGAGEMENT_REFERENCE[item.source]))
}

/** 1 for now, 0.5 at the half-life, towards 0 for old items. */
export function recencyOf(item: SocialItem, now: number): number {
  const time = item.createdAt === undefined ? Number.NaN : Date.parse(item.createdAt)
  if (Number.isNaN(time)) return UNKNOWN_RECENCY
  const ageDays = Math.max(0, now - time) / DAY_MS
  return Math.pow(0.5, ageDays / HALF_LIFE_DAYS)
}

/** The share of the query's terms found in the item; a title match counts double. */
export function relevanceOf(item: SocialItem, queryTerms: readonly string[]): number {
  if (queryTerms.length === 0) return 1
  const title = new Set(terms(item.title))
  const body = new Set(terms(`${item.text} ${item.transcript ?? ''}`))
  const found = queryTerms.reduce(
    (sum, term) => sum + (title.has(term) ? 1 : body.has(term) ? 0.6 : 0),
    0,
  )
  return Math.min(1, found / queryTerms.length)
}

export function scoreItem(item: SocialItem, query: string, now: number): ScoredItem {
  const relevance = relevanceOf(item, [...new Set(terms(query))])
  const engagement = engagementOf(item)
  const recency = recencyOf(item, now)
  const score = relevance * (0.4 + 0.35 * engagement + 0.25 * recency)
  return { item, score, relevance, engagement, recency }
}

/** Score every item and sort best first; ties keep their input order. */
export function rankItems(
  items: readonly SocialItem[],
  query: string,
  now: number,
): readonly ScoredItem[] {
  return items
    .map((item, index) => ({ scored: scoreItem(item, query, now), index }))
    .sort((a, b) => b.scored.score - a.scored.score || a.index - b.index)
    .map(({ scored }) => scored)
}
