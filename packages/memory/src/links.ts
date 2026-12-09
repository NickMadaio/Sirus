const WIKILINK = /\[\[([^\]\n]+?)\]\]/g

/** Normalize a wikilink target: no alias, heading or `.md`, lower-cased, forward slashes. */
export function normalizeTarget(raw: string): string {
  const name = raw.split('|')[0]?.split('#')[0]?.trim() ?? ''
  return name.replaceAll('\\', '/').replace(/\.md$/i, '').toLowerCase()
}

/** The distinct link targets of a note: `[[Note]]`, `[[Note|alias]]`, `[[Note#Heading]]`. */
export function extractLinks(text: string): readonly string[] {
  const targets = [...text.matchAll(WIKILINK)].map((m) => normalizeTarget(m[1] ?? ''))
  return [...new Set(targets.filter((target) => target !== ''))]
}
