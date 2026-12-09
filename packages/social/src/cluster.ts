import { terms } from './terms.js'
import type { Cluster, ScoredItem, SourceId } from './types.js'
import { canonicalUrl } from './urls.js'

const MIN_SHARED_TERMS = 2
const MIN_OVERLAP = 0.4
const LABEL_TERMS = 3

interface Group {
  readonly items: readonly ScoredItem[]
  readonly counts: ReadonlyMap<string, number>
  readonly links: ReadonlySet<string>
}

function itemTerms(scored: ScoredItem, queryTerms: ReadonlySet<string>): ReadonlySet<string> {
  const { item } = scored
  const own = terms(`${item.title} ${item.title} ${item.text.slice(0, 200)}`)
  return new Set(own.filter((t) => !queryTerms.has(t)))
}

function overlap(own: ReadonlySet<string>, group: Group): number {
  const shared = [...own].filter((t) => group.counts.has(t)).length
  if (shared < MIN_SHARED_TERMS) return 0
  return shared / Math.min(own.size, group.counts.size)
}

function addTo(group: Group, scored: ScoredItem, own: ReadonlySet<string>): Group {
  const counts = new Map(group.counts)
  for (const t of own) counts.set(t, (counts.get(t) ?? 0) + 1)
  return {
    items: [...group.items, scored],
    counts,
    links: new Set([...group.links, canonicalUrl(scored.item.url)]),
  }
}

function newGroup(scored: ScoredItem, own: ReadonlySet<string>): Group {
  return addTo({ items: [], counts: new Map(), links: new Set() }, scored, own)
}

function bestGroup(groups: readonly Group[], scored: ScoredItem, own: ReadonlySet<string>): number {
  const link = canonicalUrl(scored.item.url)
  let best = -1
  let bestOverlap = MIN_OVERLAP - Number.EPSILON
  for (const [index, group] of groups.entries()) {
    if (group.links.has(link)) return index
    const score = overlap(own, group)
    if (score > bestOverlap) {
      best = index
      bestOverlap = score
    }
  }
  return best
}

function toCluster(group: Group, query: string): Cluster {
  const label = [...group.counts.entries()]
    .sort(([a, x], [b, y]) => y - x || a.localeCompare(b))
    .slice(0, LABEL_TERMS)
    .map(([t]) => t)
    .join(' ')
  const sources = [...new Set(group.items.map((s) => s.item.source))] as SourceId[]
  const best = group.items.reduce((max, s) => Math.max(max, s.score), 0)
  const breadth = 1 + 0.15 * (sources.length - 1) + 0.05 * (group.items.length - 1)
  return { label: label === '' ? query : label, items: group.items, sources, score: best * breadth }
}

/**
 * Group a best-first list into themes by term overlap (no model). An item joins the group it
 * overlaps most, or the group that already holds the same linked URL (the same article shared
 * on two platforms); otherwise it starts a new one.
 */
export function clusterItems(ranked: readonly ScoredItem[], query: string): readonly Cluster[] {
  const queryTerms = new Set(terms(query))
  let groups: readonly Group[] = []
  for (const scored of ranked) {
    const own = itemTerms(scored, queryTerms)
    const index = bestGroup(groups, scored, own)
    groups =
      index < 0
        ? [...groups, newGroup(scored, own)]
        : groups.map((g, i) => (i === index ? addTo(g, scored, own) : g))
  }
  return groups.map((g) => toCluster(g, query)).sort((a, b) => b.score - a.score)
}
