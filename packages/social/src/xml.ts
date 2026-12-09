const NAMED: Readonly<Record<string, string>> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  '#39': "'",
}

/** Decode the XML/HTML entities that show up in feeds and caption files. */
export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, body: string) => {
    const lower = body.toLowerCase()
    if (lower.startsWith('#x') || /^#\d+$/.test(lower)) {
      const code = lower.startsWith('#x')
        ? parseInt(lower.slice(2), 16)
        : parseInt(lower.slice(1), 10)
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : ''
    }
    return NAMED[lower] ?? whole
  })
}

/** Tags are scanned with bounded patterns so a body full of unclosed `<` stays linear. */
const MAX_TAG_CHARS = 2000

/** Drop `<...>` tags (bounded, so a run of stray `<` cannot cause quadratic scanning). */
export function stripTags(html: string): string {
  return html.replace(new RegExp(`<[^<>]{0,${MAX_TAG_CHARS}}>`, 'g'), '')
}

/** Turn an HTML fragment into plain text: tags dropped, entities decoded, spaces collapsed. */
export function htmlToText(html: string): string {
  const withBreaks = html.replace(/<(br|\/p|\/li|\/div)\s*\/?>/gi, ' ')
  return decodeEntities(stripTags(withBreaks)).replace(/\s+/g, ' ').trim()
}

/** The bodies of every `<tag>...</tag>` block, in order, found in one forward pass. */
export function blocks(xml: string, tag: string, max = Infinity): readonly string[] {
  const open = new RegExp(`<${tag}(?:\\s[^<>]{0,${MAX_TAG_CHARS}})?>`, 'gi')
  const close = new RegExp(`</${tag}>`, 'gi')
  const out: string[] = []
  let from = 0
  while (out.length < max) {
    open.lastIndex = from
    const start = open.exec(xml)
    if (start === null) return out
    const bodyStart = start.index + start[0].length
    close.lastIndex = bodyStart
    const end = close.exec(xml)
    // No closing tag after this point means none can close a later opening tag either.
    if (end === null) return out
    out.push(xml.slice(bodyStart, end.index))
    from = end.index + end[0].length
  }
  return out
}

/** The text inside the first `<tag>` in `xml` (CDATA unwrapped, entities decoded), if any. */
export function tagText(xml: string, tag: string): string | undefined {
  const body = blocks(xml, tag, 1)[0]
  if (body === undefined) return undefined
  const unwrapped = body.replace(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/, '$1')
  return decodeEntities(unwrapped).trim()
}

/** An attribute of the first `<tag ...>` in `xml`, if any. */
export function tagAttr(xml: string, tag: string, attr: string): string | undefined {
  const open = new RegExp(`<${tag}\\s([^<>]{0,${MAX_TAG_CHARS}}?)/?>`, 'i').exec(xml)
  if (open?.[1] === undefined) return undefined
  const value = new RegExp(`${attr}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i').exec(open[1])
  const raw = value?.[1] ?? value?.[2]
  return raw === undefined ? undefined : decodeEntities(raw)
}
