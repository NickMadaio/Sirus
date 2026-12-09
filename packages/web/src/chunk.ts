export const CHARS_PER_TOKEN = 4
export const DEFAULT_CHUNK_TOKENS = 1200

export interface Chunk {
  readonly index: number
  /** The first heading in the chunk, without the `#` marks. */
  readonly heading: string | undefined
  readonly text: string
}

const HEADING = /^#{1,6}\s+(.*)$/

/** Split Markdown into sections at headings, ignoring `#` lines inside code fences. */
function sections(markdown: string): readonly string[] {
  const out: string[][] = [[]]
  let fenced = false
  for (const line of markdown.split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) fenced = !fenced
    if (!fenced && HEADING.test(line) && (out.at(-1)?.length ?? 0) > 0) out.push([])
    out.at(-1)?.push(line)
  }
  return out.map((lines) => lines.join('\n').trim()).filter((text) => text !== '')
}

function splitLong(text: string, maxChars: number): readonly string[] {
  if (text.length <= maxChars) return [text]
  const pieces: string[] = []
  let current = ''
  for (const paragraph of text.split(/\n{2,}/)) {
    if (current !== '' && current.length + paragraph.length + 2 > maxChars) {
      pieces.push(current)
      current = ''
    }
    current = current === '' ? paragraph : `${current}\n\n${paragraph}`
    while (current.length > maxChars) {
      pieces.push(current.slice(0, maxChars))
      current = current.slice(maxChars)
    }
  }
  return current === '' ? pieces : [...pieces, current]
}

function headingOf(text: string): string | undefined {
  const first = text.split('\n').find((line) => HEADING.test(line))
  return first === undefined ? undefined : HEADING.exec(first)?.[1]?.trim()
}

/**
 * Chunk by headings to about `targetTokens` each (4 characters per token). Small adjacent
 * sections are merged; sections over the target are split at paragraph breaks.
 */
export function chunkMarkdown(
  markdown: string,
  targetTokens = DEFAULT_CHUNK_TOKENS,
): readonly Chunk[] {
  const maxChars = targetTokens * CHARS_PER_TOKEN
  const pieces = sections(markdown).flatMap((section) => splitLong(section, maxChars))
  const merged: string[] = []
  for (const piece of pieces) {
    const last = merged.at(-1)
    if (last !== undefined && last.length + piece.length + 2 <= maxChars) {
      merged[merged.length - 1] = `${last}\n\n${piece}`
    } else merged.push(piece)
  }
  return merged.map((text, index) => ({ index, heading: headingOf(text), text }))
}
