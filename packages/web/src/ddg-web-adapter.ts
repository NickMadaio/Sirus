import { parseHTML } from 'linkedom'
import { isHttpUrl } from './url.js'
import { splitLeadingDate } from './snippet-date.js'
import type { SearchEngineAdapter } from './search-adapter.js'
import type { SearchResult, TimeRange } from './types.js'

/**
 * DuckDuckGo's own results page (`https://duckduckgo.com/?q=...`) as a real browser shows it.
 * Chosen because its robots.txt closes only `/html` and `/lite` and leaves this page open; Bing,
 * Brave, Yandex, Qwant and Mojeek all disallow their search pages (Mojeek also answered a plain
 * request with 403). The site's terms may still discourage automated queries.
 *
 * The selectors follow the page's `data-testid` markers, which are the most stable hooks it has.
 * They are not checked against a live page here; if the markup moves, `parse` returns nothing and
 * the chain falls through, which is the safe failure.
 */
const DF: Readonly<Record<TimeRange, string>> = { day: 'd', week: 'w', month: 'm', year: 'y' }

interface El {
  textContent: string | null
  getAttribute(name: string): string | null
  readonly children?: ArrayLike<El>
  querySelector(selector: string): El | null
  querySelectorAll(selector: string): ArrayLike<El>
}

/** DuckDuckGo wraps some links as `//duckduckgo.com/l/?uddg=<real url>`; unwrap them. */
export function unwrapRedirect(href: string): string {
  try {
    const url = new URL(href, 'https://duckduckgo.com')
    const target = url.hostname.endsWith('duckduckgo.com') && url.pathname === '/l/'
    return target ? (url.searchParams.get('uddg') ?? href) : url.toString()
  } catch {
    return href
  }
}

const text = (el: El | null): string => (el?.textContent ?? '').replace(/\s+/g, ' ').trim()

/** The snippet's text, with its child elements kept apart so a date does not run into the words. */
function snippetText(el: El | null): string {
  const parts = Array.from(el?.children ?? [])
    .map(text)
    .filter((part) => part !== '')
  return parts.length > 1 ? parts.join(' ') : text(el)
}

function toResult(article: El): SearchResult | undefined {
  const link = article.querySelector('a[data-testid="result-title-a"]')
  const href = link === null ? '' : unwrapRedirect(link.getAttribute('href') ?? '')
  if (!isHttpUrl(href) || new URL(href).hostname.endsWith('duckduckgo.com')) return undefined
  const { snippet, published } = splitLeadingDate(
    snippetText(article.querySelector('[data-result="snippet"]')),
  )
  return {
    title: text(link) || href,
    url: href,
    snippet,
    engine: 'duckduckgo-web',
    ...(published === undefined ? {} : { publishedAt: published }),
  }
}

export const duckDuckGoWebAdapter: SearchEngineAdapter = {
  id: 'duckduckgo-web',
  searchUrl(query, timeRange) {
    const url = new URL('https://duckduckgo.com/')
    url.searchParams.set('q', query)
    url.searchParams.set('ia', 'web')
    if (timeRange !== undefined) url.searchParams.set('df', DF[timeRange])
    return url.toString()
  },
  parse(html, limit) {
    const { document } = parseHTML(html) as unknown as { document: El }
    return Array.from(document.querySelectorAll('article[data-testid="result"]'))
      .map(toResult)
      .filter((row): row is SearchResult => row !== undefined)
      .slice(0, limit)
  },
}
