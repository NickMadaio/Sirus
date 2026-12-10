import { classifyPage, verdictNote, type Verdict } from './classify.js'
import { extractPage, type Extracted } from './extract.js'
import { fetchPage, type FetchResult, type UrlGuard } from './fetch-page.js'
import type { FetchFn } from './types.js'

export const DEFAULT_MAX_PAGE_CHARS = 200_000
/** The most times one URL may be sent to a heavier layer. */
export const MAX_ESCALATIONS_PER_URL = 2
/** The rendered read (SIRUS's own browser) is slow and heavy: one render per URL. */
export const MAX_RENDERS_PER_URL = 1

/** Hook for the rendered read: returns the page's HTML after scripts ran. Throws when it cannot. */
export type EscalateFn = (url: string, signal?: AbortSignal) => Promise<string>

export interface ReadPageOptions {
  readonly fetch: FetchFn
  readonly signal?: AbortSignal
  /** Cap on the Markdown returned. Default 200,000 characters. */
  readonly maxChars?: number
  readonly escalate?: EscalateFn
  /** Checked at every redirect hop; see `fetchPage`. */
  readonly guard?: UrlGuard
  /** How many escalations this URL may still use. Default 2. */
  readonly escalationsLeft?: number
}

export interface PageRead {
  readonly url: string
  readonly finalUrl: string
  readonly status: number
  readonly verdict: Verdict
  /** Why the verdict is not ok; empty when ok. */
  readonly note: string
  readonly title: string | undefined
  readonly byline: string | undefined
  readonly publishedAt: string | undefined
  readonly canonicalUrl: string | undefined
  readonly markdown: string
  readonly layer: 'fetch' | 'render'
  /** Escalations used by this call (0 or 1). */
  readonly escalations: number
}

function build(
  fetched: FetchResult,
  extracted: Extracted | undefined,
  verdict: Verdict,
  maxChars: number,
  layer: PageRead['layer'],
): PageRead {
  const markdown = extracted?.markdown ?? fetched.body.trim()
  return {
    url: fetched.url,
    finalUrl: fetched.finalUrl,
    status: fetched.status,
    verdict,
    note: verdictNote(verdict, fetched.status),
    title: extracted?.title,
    byline: extracted?.byline,
    publishedAt: extracted?.publishedAt,
    canonicalUrl: extracted?.canonicalUrl,
    markdown: verdict === 'ok' ? markdown.slice(0, maxChars) : '',
    layer,
    escalations: layer === 'render' ? 1 : 0,
  }
}

function analyse(fetched: FetchResult): { extracted: Extracted | undefined; verdict: Verdict } {
  const extracted =
    fetched.kind === 'html' ? extractPage(fetched.body, fetched.finalUrl) : undefined
  return { extracted, verdict: classifyPage(fetched, extracted) }
}

async function tryRender(
  fetched: FetchResult,
  options: ReadPageOptions,
): Promise<{ fetched: FetchResult; extracted: Extracted; verdict: Verdict } | undefined> {
  const { escalate, signal } = options
  if (escalate === undefined || (options.escalationsLeft ?? MAX_ESCALATIONS_PER_URL) <= 0) {
    return undefined
  }
  try {
    const html = await escalate(fetched.url, signal)
    const rendered: FetchResult = { ...fetched, status: 200, kind: 'html', body: html }
    const extracted = extractPage(html, fetched.finalUrl)
    return { fetched: rendered, extracted, verdict: classifyPage(rendered, extracted) }
  } catch {
    return undefined
  }
}

/**
 * Fetch a page, turn it into Markdown and say whether the read worked. Escalates once to the
 * rendered layer (when a hook is given) for JavaScript shells and empty pages, never for bot
 * checks or paywalls. Throws `SirusError` only for network failure, timeout and cancel.
 */
export async function readPage(url: string, options: ReadPageOptions): Promise<PageRead> {
  const maxChars = options.maxChars ?? DEFAULT_MAX_PAGE_CHARS
  const fetched = await fetchPage(url, {
    fetch: options.fetch,
    ...(options.signal === undefined ? {} : { signal: options.signal }),
    ...(options.guard === undefined ? {} : { guard: options.guard }),
  })
  const first = analyse(fetched)
  if (first.verdict === 'js_shell' || first.verdict === 'empty') {
    const rendered = await tryRender(fetched, options)
    if (rendered !== undefined) {
      return build(rendered.fetched, rendered.extracted, rendered.verdict, maxChars, 'render')
    }
  }
  return build(fetched, first.extracted, first.verdict, maxChars, 'fetch')
}
