import type { Source, TurnEvent } from '@sirus/contracts'
import { normalizeUrl } from './url.js'

export interface CollectSourcesOptions {
  /** Looks up a page title (for example `reader.titleOf`); falls back to the model's, then the host name. */
  readonly titleFor?: (url: string) => string | undefined
  /**
   * The answer text. With it, the list holds the sources the answer cites ([n]) or lists, numbered
   * the way the answer numbers them. Without it, it holds the pages that were read, 1..n.
   */
  readonly answer?: string
}

/** A page a tool found (a search result) or used (read or opened), in the order it first appeared. */
interface Page {
  readonly url: string
  readonly title?: string
  readonly callId: string
  /** Read or opened by the turn, not only seen in a list of results. */
  readonly used: boolean
  /** When it was first read or opened (the event's position), for reading order. */
  readonly readAt?: number
}

interface Listed {
  readonly n: number
  readonly url: string
  readonly title?: string
}

const READ_TOOLS: ReadonlySet<string> = new Set(['read_page', 'browser_open', 'browser_read'])
const FOUND_TOOLS: ReadonlySet<string> = new Set(['web_search', 'social_search'])

function hostOf(url: string): string {
  try {
    return new URL(url).hostname
  } catch {
    return url
  }
}

const keyOf = (url: string): string => normalizeUrl(url) ?? url

/** The pages one finished call touched: its reported links, else the address it was called with. */
function pagesOf(
  event: Extract<TurnEvent, { type: 'tool.result' }>,
  call: { readonly name: string; readonly url: string | undefined },
  at: number,
): readonly Page[] {
  const used = READ_TOOLS.has(call.name)
  const links = event.links ?? []
  const fromLinks = links.map((link) => ({
    url: link.url,
    ...(link.title === undefined ? {} : { title: link.title }),
    callId: event.callId,
    used,
    ...(used ? { readAt: at } : {}),
  }))
  if (fromLinks.length > 0 || !used || call.url === undefined) return fromLinks
  return [{ url: call.url, callId: event.callId, used, readAt: at }]
}

/** Every page of the turn, once each, in the order it first showed up. A page read stays "used". */
function pagesSeen(events: readonly TurnEvent[]): readonly Page[] {
  const calls = new Map<string, { name: string; url: string | undefined }>()
  const order: string[] = []
  const byKey = new Map<string, Page>()
  for (const [at, event] of events.entries()) {
    if (event.type === 'tool.call') {
      const url = event.args.url
      calls.set(event.callId, { name: event.name, url: typeof url === 'string' ? url : undefined })
      continue
    }
    const call = event.type === 'tool.result' ? calls.get(event.callId) : undefined
    if (event.type !== 'tool.result' || event.status !== 'ok' || call === undefined) continue
    if (!READ_TOOLS.has(call.name) && !FOUND_TOOLS.has(call.name)) continue
    for (const page of pagesOf(event, call, at)) {
      const key = keyOf(page.url)
      const before = byKey.get(key)
      if (before === undefined) order.push(key)
      const merged: Page = before === undefined ? page : mergePages(before, page)
      byKey.set(key, merged)
    }
  }
  return order.flatMap((key) => byKey.get(key) ?? [])
}

/** The same page seen twice: it keeps its first place, counts as used if either was, and keeps a title. */
function mergePages(before: Page, later: Page): Page {
  const owner = before.used || !later.used ? before : later
  const title = before.title ?? later.title
  return { ...owner, ...(title === undefined ? {} : { title }) }
}

/**
 * The results of the turn's `web_search` calls, in the order the model saw them. The tool numbers
 * them [1], [2], ... across the whole turn, so a bare [n] in the answer is the nth of these.
 */
function numberedResults(events: readonly TurnEvent[]): readonly string[] {
  const searches = new Set(
    events.flatMap((event) =>
      event.type === 'tool.call' && event.name === 'web_search' ? [event.callId] : [],
    ),
  )
  return events.flatMap((event) =>
    event.type === 'tool.result' && event.status === 'ok' && searches.has(event.callId)
      ? (event.links ?? []).map((link) => link.url)
      : [],
  )
}

const URL_IN_LINE = /https?:\/\/[^\s<>"'`\\^{|})\]]+/i
const TRAILING = /[.,;:!?]+$/
const ENTRY = /^\s*(?:[-*]\s+)?(?:\[(\d{1,3})\]|(\d{1,3})[.)])[.:)]?\s*(.*)$/

function cleanTitle(text: string): string | undefined {
  const plain = text
    .replace(/[[\]()<>*`]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s\-–—:|,.]+|[\s\-–—:|,.]+$/g, '')
  return plain === '' ? undefined : plain.slice(0, 300)
}

/** The "[n] Title - URL" lines the answer ends with, and the answer without them. */
function splitSourceList(answer: string): { listed: readonly Listed[]; body: string } {
  const listed: Listed[] = []
  const body: string[] = []
  for (const line of answer.split('\n')) {
    const entry = ENTRY.exec(line)
    const rest = entry?.[3] ?? ''
    const found = URL_IN_LINE.exec(rest)
    if (entry === null || found === null) {
      body.push(line)
      continue
    }
    const url = found[0].replace(TRAILING, '')
    const title = cleanTitle(rest.replace(found[0], ' '))
    listed.push({ n: Number(entry[1] ?? entry[2]), url, ...(title === undefined ? {} : { title }) })
  }
  return { listed, body: body.join('\n') }
}

function citedNumbers(text: string): readonly number[] {
  const numbers = [...text.matchAll(/\[(\d{1,3})\]/g)].map((match) => Number(match[1]))
  return [...new Set(numbers)].filter((n) => n > 0).sort((a, b) => a - b)
}

/**
 * The sources of an answer, from what the turn's tools reported: search results (`web_search`,
 * `social_search`), pages read (`read_page`) and pages opened or read in the browser. Only
 * addresses a tool really returned are listed, never ones the model typed from memory.
 *
 * With the answer's text, the list follows the answer: the "[n] Title - URL" lines it ends with
 * (kept under the numbers the answer uses), or, with no such lines, the [n] it cites, counted the
 * way `web_search` numbers its results across the turn. Without it (or with no citations at all), it lists the pages
 * that were read, numbered 1..n in reading order. Failed, denied and cancelled calls are left out.
 */
export function collectSources(
  events: readonly TurnEvent[],
  options: CollectSourcesOptions = {},
): readonly Source[] {
  const pages = pagesSeen(events)
  const make = (n: number, page: Page, modelTitle?: string): Source => ({
    n,
    title: options.titleFor?.(page.url) ?? modelTitle ?? page.title ?? hostOf(page.url),
    location: page.url,
    kind: 'web',
    callId: page.callId,
  })
  const readInOrder = (): readonly Source[] =>
    [...pages.filter((page) => page.used)]
      .sort((a, b) => (a.readAt ?? 0) - (b.readAt ?? 0))
      .map((page, index) => make(index + 1, page))
  if (options.answer === undefined) return readInOrder()

  const { listed, body } = splitSourceList(options.answer)
  const byKey = new Map(pages.map((page) => [keyOf(page.url), page]))
  const fromList = new Map<number, Source>()
  for (const entry of listed) {
    const page = byKey.get(keyOf(entry.url))
    if (page !== undefined && !fromList.has(entry.n)) {
      fromList.set(entry.n, make(entry.n, page, entry.title))
    }
  }
  if (fromList.size > 0) return [...fromList.values()].sort((a, b) => a.n - b.n)

  const numbered = numberedResults(events)
  const cited = citedNumbers(body).filter((n) => n <= numbered.length)
  if (cited.length === 0) return readInOrder()
  return cited.flatMap((n) => {
    const url = numbered[n - 1]
    const page = url === undefined ? undefined : byKey.get(keyOf(url))
    return page === undefined ? [] : [make(n, page)]
  })
}
