import type { DocUnits } from './doc-units.js'

const TOC_LINE_CHARS = 70
const MAX_TOC_LINES = 60

export interface ExcerptOptions {
  readonly name: string
  readonly doc: DocUnits
  /** 1-based, inclusive. */
  readonly start: number
  readonly end: number
  readonly maxChars: number
}

export interface Excerpt {
  readonly text: string
  readonly shown: number
  readonly truncated: boolean
}

function firstLine(text: string): string {
  const line = text.split('\n').find((l) => l.trim() !== '') ?? '(blank)'
  const clean = line.trim().replace(/\s+/g, ' ')
  return clean.length > TOC_LINE_CHARS ? `${clean.slice(0, TOC_LINE_CHARS)}...` : clean
}

function tableOfContents(doc: DocUnits): string {
  const shown = doc.units.slice(0, MAX_TOC_LINES)
  const rows = shown.map((unit, i) => `  ${doc.unitLabel} ${i + 1}: ${firstLine(unit)}`)
  const more =
    doc.units.length > shown.length ? [`  ... ${doc.units.length - shown.length} more`] : []
  return ['Contents:', ...rows, ...more].join('\n')
}

/** A header, a table of contents, then as many whole units as fit in `maxChars`. */
export function renderExcerpt(options: ExcerptOptions): Excerpt {
  const { doc, start, maxChars } = options
  const total = doc.units.length
  const end = Math.min(options.end, total)
  const label = doc.unitLabel
  const header = `${options.name} (${doc.format}, ${total} ${label}${total === 1 ? '' : 's'})\n${tableOfContents(doc)}\n`
  const parts: string[] = []
  let used = 0
  let stoppedAt: number | undefined
  for (let n = start; n <= end; n += 1) {
    const body = `--- ${label} ${n} ---\n${doc.units[n - 1] ?? ''}`
    const room = maxChars - used
    if (body.length > room) {
      if (parts.length === 0 && room > 0) parts.push(`${body.slice(0, room)}\n[partial]`)
      stoppedAt = n
      break
    }
    parts.push(body)
    used += body.length + 1
  }
  const shown = parts.length
  const resumeAt =
    stoppedAt === undefined ? end + 1 : stoppedAt + (shown > 0 && start === stoppedAt ? 1 : 0)
  const truncated = stoppedAt !== undefined
  const note = truncated
    ? `\n[truncated at ${label} ${stoppedAt}; ${total} ${label}s in all. Call again with startPage=${resumeAt} to continue]`
    : end < total
      ? `\n[${label}s ${end + 1}-${total} not shown]`
      : ''
  return { text: `${header}\n${parts.join('\n')}${note}`, shown, truncated }
}
