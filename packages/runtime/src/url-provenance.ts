import type { PolicyGate, ToolDefinition } from '@sirus/contracts'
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
 * turn's message or a `web_search` in this turn returned it. Anything else (a link in a page,
 * an address the model made up) was not offered by the user or a search engine.
 *
 * Links found inside a page the turn already read are NOT trusted, even on the same origin:
 * a hijacked page controls its own links, so the user is asked.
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

/** Wrap `web_search` and `social_search` so the addresses it returns are remembered for the turn that ran it. */
export function observeSearchResults(
  tools: readonly ToolDefinition[],
  provenance: UrlProvenance,
): readonly ToolDefinition[] {
  return tools.map((tool) =>
    !OBSERVED_TOOLS.has(tool.spec.name)
      ? tool
      : {
          ...tool,
          async run(input, ctx) {
            const result = await tool.run(input, ctx)
            if (result.ok) {
              const urls =
                tool.spec.name === 'social_search'
                  ? socialUrls(result.data)
                  : resultUrls(result.data)
              provenance.noteSearchResults(ctx.turnId, urls)
            }
            return result
          },
        },
  )
}
