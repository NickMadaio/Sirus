const MONTH = '(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\\.?'
const DATE = [
  `${MONTH}\\s+\\d{1,2},?\\s+\\d{4}`,
  `\\d{1,2}\\s+${MONTH},?\\s+\\d{4}`,
  '\\d{4}-\\d{2}-\\d{2}',
  '\\d+\\s+(?:minute|hour|day|week|month|year)s?\\s+ago',
].join('|')
const LEADING_DATE = new RegExp(`^(${DATE})(?:\\s*[·\\-–—:]\\s*|\\s*)(?=\\S)`, 'i')

export interface SplitSnippet {
  readonly published?: string
  readonly snippet: string
}

/**
 * A results page puts a snippet's date in its own element, so the text of the container reads
 * "Oct 20, 2026Which coding agent...". Take a leading date off the front as `published`.
 */
export function splitLeadingDate(text: string): SplitSnippet {
  const match = LEADING_DATE.exec(text)
  if (match?.[1] === undefined) return { snippet: text }
  return { published: match[1], snippet: text.slice(match[0].length).trim() }
}
