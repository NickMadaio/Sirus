/**
 * A small, safe Markdown parser. It produces a plain data tree (never HTML);
 * the view turns that tree into Preact elements, so every string is escaped by
 * construction. Only http, https and mailto links survive.
 */

export type Inline =
  | { readonly type: 'text'; readonly text: string }
  | { readonly type: 'code'; readonly text: string }
  | { readonly type: 'strong'; readonly children: readonly Inline[] }
  | { readonly type: 'em'; readonly children: readonly Inline[] }
  | { readonly type: 'link'; readonly href: string; readonly children: readonly Inline[] }
  | { readonly type: 'cite'; readonly n: number }
  /** `[[Note]]` or `[[Note|label]]`: a link to another note, resolved by the viewer. */
  | { readonly type: 'wikilink'; readonly target: string; readonly label: string }

export type Block =
  | {
      readonly type: 'heading'
      readonly level: 1 | 2 | 3 | 4
      readonly children: readonly Inline[]
    }
  | { readonly type: 'paragraph'; readonly children: readonly Inline[] }
  | {
      readonly type: 'list'
      readonly ordered: boolean
      readonly items: readonly (readonly Inline[])[]
    }
  | { readonly type: 'code'; readonly lang: string; readonly text: string }
  | { readonly type: 'quote'; readonly children: readonly Inline[] }
  | { readonly type: 'rule' }

const SAFE_PROTOCOLS = new Set(['http:', 'https:', 'mailto:'])

/** Returns the URL when it is safe to link to, else null. */
export function safeHref(raw: string): string | null {
  const trimmed = raw.trim()
  try {
    const url = new URL(trimmed)
    return SAFE_PROTOCOLS.has(url.protocol) ? trimmed : null
  } catch {
    return null
  }
}

// Order matters: code spans first so their contents are never parsed further.
const INLINE_PATTERN =
  /`([^`]+)`|\[\[([^\]\n|]+?)(?:\|([^\]\n]+?))?\]\]|\*\*(.+?)\*\*|(?<!\w)__(.+?)__(?!\w)|\*([^*\s][^*]*?)\*|(?<!\w)_([^_\s][^_]*?)_(?!\w)|\[(\d{1,3})\]|\[([^\]]+)\]\(([^)\s]+)\)/g

function pushText(out: Inline[], text: string): void {
  if (text !== '') out.push({ type: 'text', text })
}

export function parseInline(source: string, depth = 0): readonly Inline[] {
  const out: Inline[] = []
  let cursor = 0
  for (const match of source.matchAll(INLINE_PATTERN)) {
    pushText(out, source.slice(cursor, match.index))
    cursor = match.index + match[0].length
    const nest = (text: string | undefined): readonly Inline[] =>
      depth >= 3 ? [{ type: 'text', text: text ?? '' }] : parseInline(text ?? '', depth + 1)
    if (match[1] !== undefined) out.push({ type: 'code', text: match[1] })
    else if (match[2] !== undefined) {
      const target = match[2].trim()
      out.push({ type: 'wikilink', target, label: match[3]?.trim() ?? target })
    } else if (match[4] !== undefined || match[5] !== undefined)
      out.push({ type: 'strong', children: nest(match[4] ?? match[5]) })
    else if (match[6] !== undefined || match[7] !== undefined)
      out.push({ type: 'em', children: nest(match[6] ?? match[7]) })
    else if (match[8] !== undefined) out.push({ type: 'cite', n: Number(match[8]) })
    else {
      const href = safeHref(match[10] ?? '')
      if (href === null) pushText(out, match[9] ?? '')
      else out.push({ type: 'link', href, children: nest(match[9]) })
    }
  }
  pushText(out, source.slice(cursor))
  return out
}

const FENCE = /^```\s*([\w+-]*)\s*$/
const HEADING = /^(#{1,6})\s+(.*)$/
const BULLET = /^\s*[-*+]\s+(.*)$/
const NUMBERED = /^\s*\d+[.)]\s+(.*)$/
const RULE = /^\s*([-*_])(\s*\1){2,}\s*$/

function startsBlock(line: string): boolean {
  return (
    FENCE.test(line) ||
    HEADING.test(line) ||
    BULLET.test(line) ||
    NUMBERED.test(line) ||
    RULE.test(line) ||
    line.startsWith('>')
  )
}

function readFence(lines: readonly string[], start: number): { block: Block; next: number } {
  const lang = FENCE.exec(lines[start] ?? '')?.[1] ?? ''
  const body: string[] = []
  let i = start + 1
  while (i < lines.length && !/^```\s*$/.test(lines[i] ?? '')) {
    body.push(lines[i] ?? '')
    i += 1
  }
  return { block: { type: 'code', lang, text: body.join('\n') }, next: i + 1 }
}

function readList(
  lines: readonly string[],
  start: number,
  ordered: boolean,
): { block: Block; next: number } {
  const pattern = ordered ? NUMBERED : BULLET
  const items: (readonly Inline[])[] = []
  let i = start
  for (; i < lines.length; i += 1) {
    const item = pattern.exec(lines[i] ?? '')?.[1]
    if (item === undefined) break
    items.push(parseInline(item))
  }
  return { block: { type: 'list', ordered, items }, next: i }
}

function readParagraph(lines: readonly string[], start: number): { block: Block; next: number } {
  const parts: string[] = []
  let i = start
  while (
    i < lines.length &&
    (lines[i] ?? '').trim() !== '' &&
    (i === start || !startsBlock(lines[i] ?? ''))
  ) {
    parts.push((lines[i] ?? '').trim())
    i += 1
  }
  return { block: { type: 'paragraph', children: parseInline(parts.join(' ')) }, next: i }
}

function readBlock(lines: readonly string[], i: number): { block: Block; next: number } {
  const line = lines[i] ?? ''
  const heading = HEADING.exec(line)
  if (FENCE.test(line)) return readFence(lines, i)
  if (heading?.[1] !== undefined) {
    const level = Math.min(heading[1].length, 4) as 1 | 2 | 3 | 4
    return {
      block: { type: 'heading', level, children: parseInline(heading[2] ?? '') },
      next: i + 1,
    }
  }
  if (RULE.test(line)) return { block: { type: 'rule' }, next: i + 1 }
  if (BULLET.test(line)) return readList(lines, i, false)
  if (NUMBERED.test(line)) return readList(lines, i, true)
  if (line.startsWith('>'))
    return {
      block: { type: 'quote', children: parseInline(line.replace(/^>\s?/, '')) },
      next: i + 1,
    }
  return readParagraph(lines, i)
}

export function parseMarkdown(source: string): readonly Block[] {
  const lines = source.replaceAll('\r\n', '\n').split('\n')
  const blocks: Block[] = []
  let i = 0
  while (i < lines.length) {
    if ((lines[i] ?? '').trim() === '') {
      i += 1
      continue
    }
    const { block, next } = readBlock(lines, i)
    blocks.push(block)
    i = next
  }
  return blocks
}
