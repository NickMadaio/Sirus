/**
 * A small, lossless frontmatter reader. It keeps each top-level key's raw lines, so unknown keys,
 * the user's key order, comments and formatting survive a round trip untouched.
 */
export interface FrontmatterEntry {
  readonly key: string
  readonly lines: readonly string[]
}

export interface Frontmatter {
  readonly entries: readonly FrontmatterEntry[]
  /** Lines before the first key (comments, blank lines). */
  readonly preamble: readonly string[]
}

export interface ParsedNote {
  readonly frontmatter: Frontmatter | null
  readonly body: string
  readonly eol: '\n' | '\r\n'
}

export type FrontmatterValue = string | number | boolean | readonly string[]

const KEY_LINE = /^([A-Za-z0-9_][\w .-]*?)\s*:(?:\s|$)/

export function parseNote(text: string): ParsedNote {
  const eol = text.includes('\r\n') ? '\r\n' : '\n'
  const lines = text.split(eol)
  if (lines[0]?.trimEnd() !== '---') return { frontmatter: null, body: text, eol }
  const close = lines.findIndex((line, index) => index > 0 && /^(---|\.\.\.)\s*$/.test(line))
  if (close === -1) return { frontmatter: null, body: text, eol }
  const block = lines.slice(1, close)
  const preamble: string[] = []
  const entries: { key: string; lines: string[] }[] = []
  for (const line of block) {
    const match = KEY_LINE.exec(line)
    const current = entries[entries.length - 1]
    if (match?.[1] !== undefined && !/^\s/.test(line))
      entries.push({ key: match[1], lines: [line] })
    else if (current === undefined) preamble.push(line)
    else current.lines.push(line)
  }
  return { frontmatter: { entries, preamble }, body: lines.slice(close + 1).join(eol), eol }
}

export function serializeNote(note: ParsedNote): string {
  if (note.frontmatter === null) return note.body
  const { entries, preamble } = note.frontmatter
  const block = [...preamble, ...entries.flatMap((entry) => entry.lines)]
  return ['---', ...block, '---'].join(note.eol) + note.eol + note.body
}

function quoteScalar(value: string): string {
  const flat = value.replaceAll(/\s*\r?\n\s*/g, ' ')
  const plain =
    /^[\w./[\]-][\w ./[\]|,-]*$/.test(flat) && !/^(true|false|null|yes|no|[\d.]+)$/i.test(flat)
  return plain && !flat.startsWith('[') ? flat : JSON.stringify(flat)
}

function renderValue(value: FrontmatterValue): string {
  if (typeof value === 'string') return quoteScalar(value)
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  return `[${value.map(quoteScalar).join(', ')}]`
}

/** Set one key, keeping every other key in place; a new key goes last. Returns a new note. */
export function setField(note: ParsedNote, key: string, value: FrontmatterValue): ParsedNote {
  const frontmatter = note.frontmatter ?? { entries: [], preamble: [] }
  const entry: FrontmatterEntry = { key, lines: [`${key}: ${renderValue(value)}`] }
  const exists = frontmatter.entries.some((candidate) => candidate.key === key)
  const entries = exists
    ? frontmatter.entries.map((candidate) => (candidate.key === key ? entry : candidate))
    : [...frontmatter.entries, entry]
  return { ...note, frontmatter: { ...frontmatter, entries } }
}

function stripQuotes(raw: string): string {
  const text = raw.trim()
  const quoted = /^(["'])(.*)\1$/.exec(text)
  return quoted?.[2] ?? text
}

function listItems(raw: string): readonly string[] {
  const inner = raw.trim().replace(/^\[/, '').replace(/\]$/, '')
  return inner === ''
    ? []
    : inner
        .split(',')
        .map(stripQuotes)
        .filter((item) => item !== '')
}

/** A field's value as a string, a list of strings, or `undefined` when absent. */
export function getField(note: ParsedNote, key: string): string | readonly string[] | undefined {
  const entry = note.frontmatter?.entries.find((candidate) => candidate.key === key)
  const first = entry?.lines[0]
  if (entry === undefined || first === undefined) return undefined
  const inline = first.slice(first.indexOf(':') + 1).trim()
  if (inline.startsWith('[')) return listItems(inline)
  if (inline !== '') return stripQuotes(inline)
  const items = entry.lines.slice(1).map((line) => /^\s*-\s+(.*)$/.exec(line)?.[1])
  return items.filter((item): item is string => item !== undefined).map(stripQuotes)
}

export function getString(note: ParsedNote, key: string): string | undefined {
  const value = getField(note, key)
  return typeof value === 'string' ? value : undefined
}

export function getTags(note: ParsedNote): readonly string[] {
  const value = getField(note, 'tags')
  if (value === undefined) return []
  return typeof value === 'string' ? listItems(value) : value
}
