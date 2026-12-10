import type { SearchResult, TimeRange } from './types.js'

/**
 * One search engine's results page, as the browser fallback sees it: where to go, and how to read
 * the page that comes back. Small on purpose, so the engine can be swapped when one changes.
 */
export interface SearchEngineAdapter {
  readonly id: string
  searchUrl(query: string, timeRange: TimeRange | undefined): string
  /** Result titles, links and snippets from rendered HTML. Empty when the page has none. */
  parse(html: string, limit: number): readonly SearchResult[]
}
