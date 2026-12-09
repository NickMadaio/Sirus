import { createNegativeCache, type NegativeCache } from './negative-cache.js'
import { createHostLimiter, type HostLimiter } from './host-limiter.js'
import { createRobotsChecker, type RobotsChecker } from './robots.js'
import { verdictNote } from './classify.js'
import { fetchPage, type UrlGuard } from './fetch-page.js'
import {
  MAX_ESCALATIONS_PER_URL,
  MAX_RENDERS_PER_URL,
  readPage,
  type EscalateFn,
  type PageRead,
} from './read-page.js'
import { checkHost, isHttpUrl, normalizeUrl, type LookupAll } from './url.js'
import { isSirusError } from '@sirus/contracts'
import type { FetchFn, WebClock } from './types.js'

export interface PageReaderOptions {
  readonly fetch: FetchFn
  readonly clock?: WebClock
  /** Minimum gap between requests to one host. Default 1000 ms. */
  readonly minIntervalMs?: number
  /**
   * Respect robots.txt (the `*` rules). Default true. Set false only for sites the user owns or
   * has permission to read.
   */
  readonly respectRobots?: boolean
  /** Allow localhost and private-network addresses. Default false, so a page cannot steer the reader at the user's own network. */
  readonly allowPrivateHosts?: boolean
  /**
   * Resolves names so a host that points at a private address is refused (every answer is
   * checked) at the first request and at every redirect hop. Without it only the spelling of
   * the host is judged; production pairs it with `createPinnedFetch`, which also pins the
   * connection to the vetted address.
   */
  readonly lookup?: LookupAll
  readonly negativeCacheTtlMs?: number
  /**
   * The rendered read: returns a page's HTML after its scripts ran. Used for JavaScript shells and
   * empty pages, once per URL (the result is kept, so reading the same page again does not render
   * it again). It may throw when the browser is not ready; the plain read is then what you get.
   */
  readonly escalate?: EscalateFn
}

export interface PageReader {
  /** The title of a page this reader read successfully, for source lists. */
  titleOf(url: string): string | undefined
  read(
    url: string,
    options?: { readonly signal?: AbortSignal; readonly maxChars?: number },
  ): Promise<PageRead>
}

/** Rendered pages kept so a second read of the same URL needs no second render. */
const MAX_KEPT_RENDERS = 32

const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1)

function refused(url: string, verdict: PageRead['verdict'], note: string): PageRead {
  return {
    url,
    finalUrl: url,
    status: 0,
    verdict,
    note,
    title: undefined,
    byline: undefined,
    publishedAt: undefined,
    canonicalUrl: undefined,
    markdown: '',
    layer: 'fetch',
    escalations: 0,
  }
}

/**
 * The reader the tools use: `readPage` plus politeness (per-host rate limit, one request in
 * flight per host, robots.txt), a negative cache and the two-escalation cap per URL.
 */
export function createPageReader(options: PageReaderOptions): PageReader {
  const clockOption = options.clock === undefined ? {} : { clock: options.clock }
  const limiter: HostLimiter = createHostLimiter({
    ...clockOption,
    ...(options.minIntervalMs === undefined ? {} : { minIntervalMs: options.minIntervalMs }),
  })
  const negatives: NegativeCache = createNegativeCache({
    ...clockOption,
    ...(options.negativeCacheTtlMs === undefined ? {} : { ttlMs: options.negativeCacheTtlMs }),
  })
  const hostReason = (target: string): Promise<string | undefined> =>
    checkHost(new URL(target).hostname, options.lookup ?? (() => Promise.resolve([])))
  const guard: UrlGuard | undefined =
    options.allowPrivateHosts === true
      ? undefined
      : async (target) =>
          isHttpUrl(target)
            ? await hostReason(target)
            : 'local and private-network addresses are not read by this tool'
  const robots: RobotsChecker = createRobotsChecker({
    ...clockOption,
    enabled: options.respectRobots ?? true,
    fetchRobots: async (url, signal) => {
      const result = await limiter.run(
        new URL(url).host,
        () =>
          fetchPage(url, {
            fetch: options.fetch,
            ...(guard === undefined ? {} : { guard }),
            ...(signal === undefined ? {} : { signal }),
            maxBytes: 512 * 1024,
          }),
        signal,
      )
      return { status: result.status, text: result.body }
    },
  })
  const renderCount = new Map<string, number>()
  const rendered = new Map<string, string>()
  const titles = new Map<string, string>()

  const render = options.escalate
  const escalate: EscalateFn | undefined =
    render === undefined
      ? undefined
      : async (target, signal) => {
          const key = normalizeUrl(target) ?? target
          const kept = rendered.get(key)
          if (kept !== undefined) return kept
          renderCount.set(key, (renderCount.get(key) ?? 0) + 1)
          const html = await render(target, signal)
          if (rendered.size >= MAX_KEPT_RENDERS) {
            const oldest = rendered.keys().next().value
            if (oldest !== undefined) rendered.delete(oldest)
          }
          rendered.set(key, html)
          return html
        }

  async function precheck(
    url: string,
    signal: AbortSignal | undefined,
  ): Promise<PageRead | undefined> {
    if (!isHttpUrl(url))
      return refused(url, 'not_html', 'Only http and https addresses can be read.')
    const reason = options.allowPrivateHosts === true ? undefined : await hostReason(url)
    if (reason !== undefined) return refused(url, 'blocked', `${capital(reason)}.`)
    const known = negatives.get(url)
    if (known !== undefined) {
      return refused(url, known, `${verdictNote(known)} (remembered from an earlier read)`)
    }
    if (!(await robots.allowed(url, signal))) {
      return refused(
        url,
        'blocked',
        "The site's robots.txt asks automated readers to stay away from this page.",
      )
    }
    return undefined
  }

  return {
    titleOf: (url) => titles.get(normalizeUrl(url) ?? url),
    async read(url, call = {}) {
      const refusal = await precheck(url, call.signal)
      if (refusal !== undefined) return refusal
      const key = normalizeUrl(url) ?? url
      const rendersLeft = rendered.has(key)
        ? MAX_RENDERS_PER_URL
        : Math.max(0, MAX_RENDERS_PER_URL - (renderCount.get(key) ?? 0))
      const result = await limiter
        .run(
          new URL(url).host,
          () =>
            readPage(url, {
              fetch: options.fetch,
              ...(call.signal === undefined ? {} : { signal: call.signal }),
              ...(call.maxChars === undefined ? {} : { maxChars: call.maxChars }),
              ...(escalate === undefined ? {} : { escalate }),
              ...(guard === undefined ? {} : { guard }),
              escalationsLeft: Math.min(MAX_ESCALATIONS_PER_URL, rendersLeft),
            }),
          call.signal,
        )
        .catch((error: unknown) => {
          if (!isSirusError(error) || error.code !== 'policy_denied') throw error
          return refused(url, 'blocked', error.message)
        })
      negatives.set(url, result.verdict)
      if (result.verdict === 'ok' && result.title !== undefined) titles.set(key, result.title)
      return result
    },
  }
}
