import type { PolicyGate, ToolDefinition, ToolResult } from '@sirus/contracts'
import { normalizeUrl } from '@sirus/web'

/** The card line shown when a page is to be read at an address nobody offered. */
export const PAGE_ORIGIN_LINE = 'This address came from page content, not from you or a search'

/** Tools whose `url` argument must have a known origin to run without asking. */
const GUARDED_TOOLS: ReadonlySet<string> = new Set(['read_page', 'browser_open'])

const URL_PATTERN = /https?:\/\/[^\s<>"'`\\^{|}]+/gi
const TRAILING = /[.,;:!?)\]]+$/

/** The http(s) addresses written in some text, without the punctuation that follows them. */
export function extractUrls(text: string): readonly string[] {
  return (text.match(URL_PATTERN) ?? []).map((url) => url.replace(TRAILING, ''))
}

/**
 * Where each turn's addresses came from. An address is "known" when the user typed it in this
 * turn's message, or an earlier web tool result in this turn showed it: a search result, or a
 * link in a page the turn read or has open. Anything else is an address the model made up, and
 * the modes that guard against that ask before reading it.
 */
export interface UrlProvenance {
  begin(turnId: string, userText: string): void
  noteSearchResults(turnId: string, urls: readonly string[]): void
  known(turnId: string, url: string): boolean
  /** True only when the user typed this address in this turn's message (a search result does not count). */
  typed(turnId: string, url: string): boolean
  end(turnId: string): void
}

export function createUrlProvenance(): UrlProvenance {
  let turns: ReadonlyMap<string, ReadonlySet<string>> = new Map()
  let typedTurns: ReadonlyMap<string, ReadonlySet<string>> = new Map()
  const normalized = (urls: readonly string[]): readonly string[] =>
    urls.flatMap((url) => normalizeUrl(url) ?? [])
  const add = (turnId: string, urls: readonly string[]): void => {
    const current = turns.get(turnId)
    if (current === undefined) return
    turns = new Map(turns).set(turnId, new Set([...current, ...normalized(urls)]))
  }
  return {
    begin(turnId, userText) {
      const mine = new Set(normalized(extractUrls(userText)))
      turns = new Map(turns).set(turnId, mine)
      typedTurns = new Map(typedTurns).set(turnId, mine)
    },
    noteSearchResults: add,
    known(turnId, url) {
      const normal = normalizeUrl(url)
      return normal !== undefined && turns.get(turnId)?.has(normal) === true
    },
    typed(turnId, url) {
      const normal = normalizeUrl(url)
      return normal !== undefined && typedTurns.get(turnId)?.has(normal) === true
    },
    end(turnId) {
      turns = new Map([...turns].filter(([id]) => id !== turnId))
      typedTurns = new Map([...typedTurns].filter(([id]) => id !== turnId))
    },
  }
}

/** Ask before reading an address that came from neither the user nor a search in this turn. */
export function withUrlProvenance(inner: PolicyGate, provenance: UrlProvenance): PolicyGate {
  return {
    async decide(call, tool, input) {
      const decision = await inner.decide(call, tool, input)
      if (decision.action === 'block' || !GUARDED_TOOLS.has(call.name)) return decision
      const url = call.arguments.url
      if (typeof url === 'string' && provenance.known(input.turnId, url)) return decision
      const shown = typeof url === 'string' ? url : 'an address SIRUS could not read'
      const lines = [...new Set([...(decision.lines ?? []), `Reads ${shown}`, PAGE_ORIGIN_LINE])]
      return { action: 'ask', reason: `${shown} did not come from the user or a search`, lines }
    },
  }
}

/** The addresses a `social_search` named: each item and the discussion it came from. */
function socialUrls(data: unknown): readonly string[] {
  const clusters = (data as { clusters?: unknown } | null | undefined)?.clusters
  if (!Array.isArray(clusters)) return []
  return clusters.flatMap((cluster: unknown) => {
    const items = (cluster as { items?: unknown } | null)?.items
    if (!Array.isArray(items)) return []
    return items.flatMap((scored: unknown) => {
      const item = (scored as { item?: { url?: unknown; threadUrl?: unknown } } | null)?.item
      return [item?.url, item?.threadUrl].filter((url): url is string => typeof url === 'string')
    })
  })
}

function resultUrls(data: unknown): readonly string[] {
  const results = (data as { results?: unknown } | null | undefined)?.results
  if (!Array.isArray(results)) return []
  return results.flatMap((item: unknown) => {
    const url = (item as { url?: unknown } | null)?.url
    return typeof url === 'string' ? [url] : []
  })
}

const OBSERVED_TOOLS: ReadonlySet<string> = new Set(['web_search', 'social_search'])

/** Tools whose text shows page links and the page's own address. */
const PAGE_TOOLS: ReadonlySet<string> = new Set(['read_page', 'browser_snapshot', 'browser_read'])

function pageUrls(result: { content: string; data?: unknown }): readonly string[] {
  const own = (result.data as { url?: unknown } | null | undefined)?.url
  return [...extractUrls(result.content), ...(typeof own === 'string' ? [own] : [])]
}

function urlsOf(name: string, result: ToolResult): readonly string[] {
  if (name === 'social_search') return socialUrls(result.data)
  if (name === 'web_search') return resultUrls(result.data)
  return pageUrls(result)
}

/**
 * Wrap the web tools so the addresses their results show (search results, links in a page) are
 * remembered for the turn that ran them.
 */
export function observeSearchResults(
  tools: readonly ToolDefinition[],
  provenance: UrlProvenance,
): readonly ToolDefinition[] {
  return tools.map((tool) =>
    !OBSERVED_TOOLS.has(tool.spec.name) && !PAGE_TOOLS.has(tool.spec.name)
      ? tool
      : {
          ...tool,
          async run(input, ctx) {
            const result = await tool.run(input, ctx)
            if (result.ok) provenance.noteSearchResults(ctx.turnId, urlsOf(tool.spec.name, result))
            return result
          },
        },
  )
}
