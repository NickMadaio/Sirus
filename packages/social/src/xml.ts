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

/** Turn an HTML fragment into plain text: tags dropped, entities decoded, spaces collapsed. */
export function htmlToText(html: string): string {
  const withBreaks = html.replace(/<(br|\/p|\/li|\/div)\s*\/?>/gi, ' ')
  const noTags = withBreaks.replace(/<[^>]*>/g, '')
  return decodeEntities(noTags).replace(/\s+/g, ' ').trim()
}

/** The text inside the first `<tag>` in `xml` (CDATA unwrapped, entities decoded), if any. */
export function tagText(xml: string, tag: string): string | undefined {
  const match = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, 'i').exec(xml)
  if (match?.[1] === undefined) return undefined
  const body = match[1].replace(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/, '$1')
  return decodeEntities(body).trim()
}

/** An attribute of the first `<tag ...>` in `xml`, if any. */
export function tagAttr(xml: string, tag: string, attr: string): string | undefined {
  const open = new RegExp(`<${tag}\\s([^>]*?)/?>`, 'i').exec(xml)
  if (open?.[1] === undefined) return undefined
  const value = new RegExp(`${attr}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i').exec(open[1])
  const raw = value?.[1] ?? value?.[2]
  return raw === undefined ? undefined : decodeEntities(raw)
}

/** The bodies of every `<tag>...</tag>` block, in order. */
export function blocks(xml: string, tag: string): readonly string[] {
  const out: string[] = []
  const pattern = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, 'gi')
  for (const match of xml.matchAll(pattern)) out.push(match[1] ?? '')
  return out
}
