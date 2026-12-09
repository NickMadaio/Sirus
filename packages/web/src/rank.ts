import type { Chunk } from './chunk.js'

const STOPWORDS = new Set(
  'a an and are as at be by for from how i in is it of on or that the this to was what when where which who why with'.split(
    ' ',
  ),
)
const K1 = 1.5
const B = 0.75

export function tokenize(text: string): readonly string[] {
  return (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter(
    (term) => term.length > 1 && !STOPWORDS.has(term),
  )
}

function termCounts(terms: readonly string[]): ReadonlyMap<string, number> {
  const counts = new Map<string, number>()
  for (const term of terms) counts.set(term, (counts.get(term) ?? 0) + 1)
  return counts
}

export interface ScoredChunk {
  readonly chunk: Chunk
  readonly score: number
}

/** BM25 over the chunks; every chunk is scored, in document order. */
export function scoreChunks(chunks: readonly Chunk[], query: string): readonly ScoredChunk[] {
  const queryTerms = [...new Set(tokenize(query))]
  const docs = chunks.map((chunk) => tokenize(chunk.text))
  const counts = docs.map(termCounts)
  const average = docs.reduce((sum, doc) => sum + doc.length, 0) / Math.max(1, docs.length)
  const idf = (term: string): number => {
    const containing = counts.filter((count) => count.has(term)).length
    return Math.log(1 + (chunks.length - containing + 0.5) / (containing + 0.5))
  }
  return chunks.map((chunk, i) => {
    const length = docs[i]?.length ?? 0
    const score = queryTerms.reduce((sum, term) => {
      const tf = counts[i]?.get(term) ?? 0
      if (tf === 0) return sum
      const norm = tf * (K1 + 1)
      return sum + (idf(term) * norm) / (tf + K1 * (1 - B + (B * length) / Math.max(1, average)))
    }, 0)
    return { chunk, score }
  })
}

export interface Selection {
  /** The chosen chunks' text, in document order. */
  readonly chunks: readonly Chunk[]
  readonly omitted: number
}

const MIN_PARTIAL_CHARS = 300

/**
 * The best chunks for a query within a character budget. With no query, or no term overlap, the
 * page is read from the top. The last chunk is cut to fit when at least 300 characters remain.
 */
export function selectChunks(
  chunks: readonly Chunk[],
  query: string | undefined,
  maxChars: number,
): Selection {
  const scored = scoreChunks(chunks, query ?? '')
  const relevant = scored.filter((item) => item.score > 0)
  const ordered =
    relevant.length === 0
      ? scored
      : [...relevant].sort((a, b) => b.score - a.score || a.chunk.index - b.chunk.index)
  const picked: Chunk[] = []
  let used = 0
  for (const { chunk } of ordered) {
    const room = maxChars - used
    if (chunk.text.length <= room) {
      picked.push(chunk)
      used += chunk.text.length + 2
    } else if (picked.length === 0 || room >= MIN_PARTIAL_CHARS) {
      picked.push({
        ...chunk,
        text: `${chunk.text.slice(0, Math.max(room, 0))}\n[cut: ask with a query or a larger maxChars]`,
      })
      break
    } else break
  }
  const sorted = [...picked].sort((a, b) => a.index - b.index)
  return { chunks: sorted, omitted: chunks.length - sorted.length }
}
