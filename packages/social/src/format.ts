import type { Cluster, ScoredItem, SocialResult, SourceReport } from './types.js'

const SOURCE_NAMES = { hn: 'Hacker News', reddit: 'Reddit', youtube: 'YouTube', x: 'X' } as const
const ITEMS_PER_CLUSTER = 3
const MAX_EXCERPT = 240
const MAX_TITLE = 200
const MAX_SHORT = 80
const MAX_URL = 500

/** One line, no control characters, at most `max` characters: content cannot start a new line. */
export function oneLine(value: string, max: number): string {
  const flat = value.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\s]+/gu, ' ').trim()
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat
}

function contactedLine(reports: readonly SourceReport[]): string {
  const parts = reports.map((r) => {
    const name = SOURCE_NAMES[r.source]
    if (r.status === 'disabled') return `${name} (off)`
    const hosts = r.contacted.map((h) => oneLine(h, MAX_SHORT)).join(', ')
    const state =
      r.status === 'ok'
        ? `${r.count} found`
        : `failed: ${oneLine(r.detail ?? 'no answer', MAX_TITLE)}`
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
    item.author === undefined ? undefined : `by ${oneLine(item.author, MAX_SHORT)}`,
  ]
    .filter((part) => part !== undefined)
    .join(' | ')
}

function itemLines(scored: ScoredItem, number: number): readonly string[] {
  const { item } = scored
  const excerpt = oneLine(item.text, MAX_EXCERPT)
  const url = oneLine(item.url, MAX_URL)
  const title = oneLine(item.title, MAX_TITLE)
  return [
    `[${number}] ${title === '' ? url : title}`,
    `    ${stats(scored)}`,
    `    ${url}`,
    ...(item.threadUrl === item.url ? [] : [`    thread: ${oneLine(item.threadUrl, MAX_URL)}`]),
    ...(excerpt === '' ? [] : [`    ${excerpt}`]),
    ...(item.note === undefined ? [] : [`    note: ${oneLine(item.note, MAX_TITLE)}`]),
  ]
}

/** The threads `formatResult` shows, in its numbering, as `{ url, title }` for the source list. */
export function socialLinks(
  result: SocialResult,
  limit: number,
): readonly { readonly url: string; readonly title?: string }[] {
  return visibleItems(result.clusters, limit).flatMap((cluster) =>
    cluster.items.map(({ item }) => {
      const title = oneLine(item.title, MAX_TITLE)
      return title === '' ? { url: item.url } : { url: item.url, title }
    }),
  )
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
  const header = `Social search for "${oneLine(result.query, MAX_TITLE)}": ${total} threads in ${result.clusters.length} themes.`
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
    return [`Theme ${index + 1}: ${oneLine(cluster.label, MAX_TITLE)} (${spans})`, ...lines]
  })
  return [header, ...themes, contactedLine(result.reports)].join('\n')
}
