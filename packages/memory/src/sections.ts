import { parseNote } from './frontmatter.js'

export const LOG_OPEN = '<!-- brain:log -->'
export const LOG_CLOSE = '<!-- /brain:log -->'

export interface Heading {
  readonly level: number
  readonly text: string
  /** Index of the heading line in the body's lines. */
  readonly line: number
}

function eolOf(text: string): string {
  return text.includes('\r\n') ? '\r\n' : '\n'
}

/** Headings of a body, ignoring fenced code blocks. */
export function listHeadings(body: string): readonly Heading[] {
  const found: Heading[] = []
  let fence: string | null = null
  body.split(eolOf(body)).forEach((line, index) => {
    const marker = /^\s*(```|~~~)/.exec(line)?.[1]
    if (marker !== undefined) fence = fence === null ? marker : fence === marker ? null : fence
    const match = fence === null ? /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line) : null
    if (match?.[1] !== undefined && match[2] !== undefined) {
      found.push({ level: match[1].length, text: match[2], line: index })
    }
  })
  return found
}

function normalizeHeading(input: string): string {
  return input
    .replace(/^#+\s*/, '')
    .trim()
    .toLowerCase()
}

export interface SectionRange {
  readonly heading: Heading
  /** First line after the heading line. */
  readonly start: number
  /** One past the last line of the section. */
  readonly end: number
}

export function findSection(body: string, name: string): SectionRange | null {
  const headings = listHeadings(body)
  const wanted = normalizeHeading(name)
  const heading = headings.find((candidate) => candidate.text.toLowerCase() === wanted)
  if (heading === undefined) return null
  const next = headings.find((c) => c.line > heading.line && c.level <= heading.level)
  const total = body.split(eolOf(body)).length
  return { heading, start: heading.line + 1, end: next?.line ?? total }
}

export interface SectionEdit {
  readonly text: string
  readonly created: boolean
}

function trimEdges(text: string): string {
  return text.replace(/^(\r?\n)+/, '').replace(/(\r?\n)+$/, '')
}

/**
 * Replace the content under one heading, leaving everything else byte-for-byte as it was.
 * With `createIfMissing`, a missing section is added at the end. Returns `null` otherwise.
 */
export function replaceSection(
  text: string,
  name: string,
  content: string,
  createIfMissing = false,
): SectionEdit | null {
  const parsed = parseNote(text)
  const eol = eolOf(text)
  const section = findSection(parsed.body, name)
  const fresh = trimEdges(content).split(/\r?\n/)
  if (section === null) {
    if (!createIfMissing) return null
    const heading = `## ${normalizeHeading(name) === '' ? 'Notes' : name.replace(/^#+\s*/, '').trim()}`
    const tail = text.endsWith('\n') || text === '' ? '' : eol
    return {
      text: `${text}${tail}${eol}${heading}${eol}${eol}${fresh.join(eol)}${eol}`,
      created: true,
    }
  }
  const lines = parsed.body.split(eol)
  const replacement = ['', ...fresh, '']
  const body = [...lines.slice(0, section.start), ...replacement, ...lines.slice(section.end)]
  const head = text.slice(0, text.length - parsed.body.length)
  return { text: head + body.join(eol), created: false }
}

/** Add a line inside the first log block in the section (or the whole note); makes the block if missing. */
export function appendToLogBlock(text: string, entry: string, heading?: string): string {
  const eol = eolOf(text)
  const lines = text.split(eol)
  const parsed = parseNote(text)
  const offset = lines.length - parsed.body.split(eol).length
  const range = heading === undefined ? null : findSection(parsed.body, heading)
  const from = range === null ? 0 : range.start + offset
  const to = range === null ? lines.length : range.end + offset
  const missingSection = heading !== undefined && range === null
  const close = missingSection
    ? -1
    : lines.findIndex((line, i) => i >= from && i < to && line.trim() === LOG_CLOSE)
  if (close !== -1) return [...lines.slice(0, close), entry, ...lines.slice(close)].join(eol)
  if (missingSection) {
    const tail = text.endsWith('\n') || text === '' ? '' : eol
    return `${text}${tail}${eol}## ${heading}${eol}${eol}${LOG_OPEN}${eol}${entry}${eol}${LOG_CLOSE}${eol}`
  }
  const at = range === null ? lines.length : range.end + offset
  const insertAt = range === null && lines[lines.length - 1] === '' ? lines.length - 1 : at
  const lead = insertAt > 0 && lines[insertAt - 1] === '' ? [] : ['']
  const trail = range !== null && at < lines.length ? [''] : []
  const block = [...lead, LOG_OPEN, entry, LOG_CLOSE, ...trail]
  return [...lines.slice(0, insertAt), ...block, ...lines.slice(insertAt)].join(eol)
}
