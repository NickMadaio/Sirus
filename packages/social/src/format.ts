import type { Cluster, ScoredItem, SocialResult, SourceReport } from './types.js'

const SOURCE_NAMES = { hn: 'Hacker News', reddit: 'Reddit', youtube: 'YouTube', x: 'X' } as const
const ITEMS_PER_CLUSTER = 3
const MAX_EXCERPT = 240

function contactedLine(reports: readonly SourceReport[]): string {
  const parts = reports.map((r) => {
    const name = SOURCE_NAMES[r.source]
    if (r.status === 'disabled') return `${name} (off)`
    const hosts = r.contacted.join(', ')
    const state = r.status === 'ok' ? `${r.count} found` : `failed: ${r.detail ?? 'no answer'}`
    return `${name} [${hosts === '' ? 'nothing contacted' : hosts}] ${state}`
  })
  return `Sources contacted: ${parts.join('; ')}`
}

function stats(scored: ScoredItem): string {
  const { item } = scored
  const noun = item.source === 'youtube' ? 'views' : 'points'
  return [
    SOURCE_NAMES[item.source],
    item.score === undefined ? undefined : `${Math.round(item.score)} ${noun}`,
    item.comments === undefined ? undefined : `${item.comments} comments`,
    item.createdAt?.slice(0, 10),
    item.author === undefined ? undefined : `by ${item.author}`,
  ]
    .filter((part) => part !== undefined)
    .join(' | ')
}

function itemLines(scored: ScoredItem, number: number): readonly string[] {
  const { item } = scored
  const excerpt = item.text.replace(/\s+/g, ' ').trim().slice(0, MAX_EXCERPT)
  return [
    `[${number}] ${item.title === '' ? item.url : item.title}`,
    `    ${stats(scored)}`,
    `    ${item.url}`,
    ...(item.threadUrl === item.url ? [] : [`    thread: ${item.threadUrl}`]),
    ...(excerpt === '' ? [] : [`    ${excerpt}`]),
    ...(item.note === undefined ? [] : [`    note: ${item.note}`]),
  ]
}

/** The top items of each theme, numbered across the whole answer. */
export function visibleItems(clusters: readonly Cluster[], limit: number): readonly Cluster[] {
  let left = limit
  return clusters.flatMap((cluster) => {
    if (left <= 0) return []
    const items = cluster.items.slice(0, Math.min(ITEMS_PER_CLUSTER, left))
    left -= items.length
    return [{ ...cluster, items }]
  })
}

export function formatResult(result: SocialResult, limit: number): string {
  const shown = visibleItems(result.clusters, limit)
  const total = result.clusters.reduce((n, c) => n + c.items.length, 0)
  const header = `Social search for "${result.query}": ${total} threads in ${result.clusters.length} themes.`
  if (shown.length === 0) {
    return [
      header,
      'No threads found. Try different words or more sources.',
      contactedLine(result.reports),
    ].join('\n')
  }
  let number = 0
  const themes = shown.flatMap((cluster, index) => {
    const lines = cluster.items.flatMap((scored) => {
      number += 1
      return itemLines(scored, number)
    })
    const spans = cluster.sources.map((s) => SOURCE_NAMES[s]).join(', ')
    return [`Theme ${index + 1}: ${cluster.label} (${spans})`, ...lines]
  })
  return [header, ...themes, contactedLine(result.reports)].join('\n')
}
