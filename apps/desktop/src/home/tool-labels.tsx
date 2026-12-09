import type { ToolCardView } from '../state/turn-view.js'
import { abbreviateHome } from './project-paths.js'

const MAX_QUERY = 40

const FIXED: Readonly<Record<string, string>> = {
  front_app: 'Checked the front app',
  running_apps: 'Listed open apps',
  system_status: 'Checked your Mac',
  look_at_screen: 'Looked at your screen',
  read_note: 'Read a note',
  remember: 'Saved to memory',
  update_note: 'Edited a note',
  read_skill_file: 'Read a skill file',
}

/** The browser's tools in plain words. Their arguments are element references, so most stay general. */
const BROWSER_FIXED: Readonly<Record<string, string>> = {
  browser_snapshot: 'Looked at the page',
  browser_click: 'Clicked on the page',
  browser_type: 'Typed into a field',
  browser_back: 'Went back',
  browser_read: 'Read the page',
}

const SEARCHES: Readonly<Record<string, { readonly verb: string; readonly bare: string }>> = {
  find_files: { verb: 'Searched files for', bare: 'Searched files' },
  recall: { verb: 'Searched memory for', bare: 'Searched memory' },
}

function queryOf(args: Readonly<Record<string, unknown>>): string | null {
  const value = args.query
  if (typeof value !== 'string' || value.trim() === '') return null
  const text = value.trim()
  return text.length > MAX_QUERY ? `${text.slice(0, MAX_QUERY)}…` : text
}

function skillTitle(args: Readonly<Record<string, unknown>>): string {
  const name = args.name
  return typeof name === 'string' && name.trim() !== ''
    ? `Used the “${name.trim()}” skill`
    : 'Used a skill'
}

function hostOf(value: unknown): string | null {
  if (typeof value !== 'string') return null
  try {
    return new URL(value).hostname.replace(/^www\./, '') || null
  } catch {
    return null
  }
}

function browserTitle(card: ToolCardView): string | null {
  if (card.name === 'browser_open') {
    const host = hostOf(card.args.url)
    return host === null ? 'Opened a page' : `Opened ${host}`
  }
  if (card.name === 'browser_select') {
    const value = card.args.value
    return typeof value === 'string' && value.trim() !== ''
      ? `Chose “${value.trim().slice(0, MAX_QUERY)}”`
      : 'Chose an option'
  }
  return BROWSER_FIXED[card.name] ?? null
}

/** Who answered a search, as the small badge shows it. */
const SOURCE_NAMES: Readonly<Record<string, string>> = {
  searxng: 'SearXNG',
  brave: 'Brave',
  tavily: 'Tavily',
  'tavily-keyless': 'Tavily',
  exa: 'Exa',
  ddgs: 'DuckDuckGo',
  browser: 'browser',
  wikipedia: 'Wikipedia',
  'ddg-instant': 'DuckDuckGo',
}

/** "via Tavily" for a search that finished, from the source the core named; null for anything else. */
export function sourceBadge(card: ToolCardView): string | null {
  if (card.name !== 'web_search' || card.status !== 'ok' || card.source === undefined) return null
  return `via ${SOURCE_NAMES[card.source] ?? card.source}`
}

/**
 * The finished-call title for the awareness and memory tools ("Checked the front app"), or null
 * for any other tool or a call that is still running or did not succeed (those keep the loop's
 * own label).
 */
export function doneTitle(card: ToolCardView): string | null {
  if (card.status !== 'ok') return null
  if (card.name === 'use_skill') return skillTitle(card.args)
  const fixed = FIXED[card.name]
  if (fixed !== undefined) return fixed
  if (card.name.startsWith('browser_')) return browserTitle(card)
  const search = SEARCHES[card.name]
  if (search === undefined) return null
  const query = queryOf(card.args)
  return query === null ? search.bare : `${search.verb} “${query}”`
}

/** Found paths as a compact list, home written as ~. The text is rendered as text, never HTML. */
export function PathList({ paths }: { readonly paths: readonly string[] }) {
  return (
    <ul class="tool-paths" aria-label="Files found">
      {paths.map((path) => (
        <li key={path} title={path}>
          {abbreviateHome(path)}
        </li>
      ))}
    </ul>
  )
}
