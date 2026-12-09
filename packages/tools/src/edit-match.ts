/**
 * Locating a search block in a file: exact first, then whitespace-normalised lines, then the
 * best line-similarity window (>= 0.9). Pure functions; no I/O.
 */

export type MatchStrategy = 'exact' | 'whitespace' | 'similar'

export interface MatchRange {
  readonly start: number
  readonly end: number
  /** 1-based line where the match begins. */
  readonly line: number
}

export type MatchOutcome =
  | { readonly kind: 'found'; readonly strategy: MatchStrategy; readonly range: MatchRange }
  | { readonly kind: 'ambiguous'; readonly lines: readonly number[] }
  | { readonly kind: 'none'; readonly hint?: string }

export const SIMILARITY_THRESHOLD = 0.9
const MAX_SEARCH_LINES = 200
const MAX_WINDOWS = 20_000

const lineAt = (text: string, offset: number): number => {
  let line = 1
  for (let i = 0; i < offset; i += 1) if (text.charCodeAt(i) === 10) line += 1
  return line
}

function exactRanges(content: string, search: string): readonly MatchRange[] {
  const ranges: MatchRange[] = []
  let from = 0
  for (;;) {
    const at = content.indexOf(search, from)
    if (at === -1) return ranges
    ranges.push({ start: at, end: at + search.length, line: lineAt(content, at) })
    from = at + Math.max(search.length, 1)
  }
}

const normalizeLine = (line: string): string => line.trim().replace(/\s+/g, ' ')

interface LineSpan {
  readonly start: number
  readonly end: number
  readonly norm: string
}

function lineSpans(content: string): readonly LineSpan[] {
  const spans: LineSpan[] = []
  let start = 0
  for (const raw of content.split('\n')) {
    const end = start + raw.length
    const text = raw.endsWith('\r') ? raw.slice(0, -1) : raw
    spans.push({ start, end: start + text.length, norm: normalizeLine(text) })
    start = end + 1
  }
  return spans
}

/** Levenshtein similarity in [0, 1]. */
export function similarity(a: string, b: string): number {
  if (a === b) return 1
  const longest = Math.max(a.length, b.length)
  if (longest === 0) return 1
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i += 1) {
    const row = [i]
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      row.push(
        Math.min((previous[j] ?? 0) + 1, (row[j - 1] ?? 0) + 1, (previous[j - 1] ?? 0) + cost),
      )
    }
    previous = row
  }
  return 1 - (previous[b.length] ?? longest) / longest
}

function windowScore(spans: readonly LineSpan[], at: number, needle: readonly string[]): number {
  let total = 0
  for (let k = 0; k < needle.length; k += 1) {
    total += similarity(spans[at + k]?.norm ?? '', needle[k] ?? '')
  }
  return total / needle.length
}

function rangeOf(
  content: string,
  spans: readonly LineSpan[],
  at: number,
  count: number,
): MatchRange {
  const first = spans[at]
  const last = spans[at + count - 1]
  const start = first?.start ?? 0
  return { start, end: last?.end ?? start, line: at + 1 }
}

export function searchLines(search: string): readonly string[] {
  const lines = search.split('\n').map(normalizeLine)
  return lines[lines.length - 1] === '' && lines.length > 1 ? lines.slice(0, -1) : lines
}

function whitespaceWindows(
  spans: readonly LineSpan[],
  needle: readonly string[],
): readonly number[] {
  const hits: number[] = []
  for (let at = 0; at + needle.length <= spans.length; at += 1) {
    if (needle.every((line, k) => spans[at + k]?.norm === line)) hits.push(at)
  }
  return hits
}

function bestSimilarWindows(
  spans: readonly LineSpan[],
  needle: readonly string[],
): readonly number[] {
  const windows = spans.length - needle.length + 1
  if (needle.length > MAX_SEARCH_LINES || windows > MAX_WINDOWS) return []
  const scored: { at: number; score: number }[] = []
  for (let at = 0; at < windows; at += 1) {
    const score = windowScore(spans, at, needle)
    if (score >= SIMILARITY_THRESHOLD) scored.push({ at, score })
  }
  // Overlapping windows are one match: keep the best of each overlapping run.
  scored.sort((x, y) => y.score - x.score)
  const kept: number[] = []
  for (const { at } of scored) {
    if (kept.every((other) => Math.abs(other - at) >= needle.length)) kept.push(at)
  }
  return kept.sort((x, y) => x - y)
}

function lineOutcome(
  content: string,
  spans: readonly LineSpan[],
  hits: readonly number[],
  count: number,
  strategy: MatchStrategy,
): MatchOutcome | undefined {
  const [only] = hits
  if (hits.length === 0 || only === undefined) return undefined
  if (hits.length > 1) return { kind: 'ambiguous', lines: hits.map((at) => at + 1) }
  return { kind: 'found', strategy, range: rangeOf(content, spans, only, count) }
}

/** Find where `search` occurs in `content`. Line endings must already be normalised alike. */
export function locate(content: string, search: string): MatchOutcome {
  const exact = exactRanges(content, search)
  const [first] = exact
  if (first !== undefined) {
    if (exact.length > 1) return { kind: 'ambiguous', lines: exact.map((r) => r.line) }
    return { kind: 'found', strategy: 'exact', range: first }
  }
  const needle = searchLines(search)
  if (needle.every((line) => line === '')) return { kind: 'none' }
  const spans = lineSpans(content)
  const byWhitespace = lineOutcome(
    content,
    spans,
    whitespaceWindows(spans, needle),
    needle.length,
    'whitespace',
  )
  if (byWhitespace !== undefined) return byWhitespace
  const similar = lineOutcome(
    content,
    spans,
    bestSimilarWindows(spans, needle),
    needle.length,
    'similar',
  )
  return similar ?? { kind: 'none' }
}

/** For error messages: the file line most like the first non-blank search line. */
export function closestLine(content: string, search: string): string | undefined {
  const target = searchLines(search).find((line) => line !== '')
  if (target === undefined) return undefined
  let best: { score: number; line: number } | undefined
  lineSpans(content).forEach((span, index) => {
    const score = similarity(span.norm, target)
    if (score > 0.6 && (best === undefined || score > best.score)) best = { score, line: index + 1 }
  })
  const found = best as { score: number; line: number } | undefined
  return found === undefined ? undefined : `closest line is ${found.line}`
}
