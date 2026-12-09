import { z } from 'zod'

/** A fetch function; the global `fetch` fits, and tests pass a fake. */
export type FetchFn = (input: string, init?: RequestInit) => Promise<Response>

/** One web search hit, as the injected `webSearch` returns it. */
export interface WebHit {
  readonly title: string
  readonly url: string
  readonly snippet: string
  readonly publishedAt?: string
}

/** The injected web search (the `web_search` chain in production, a spy in tests). */
export type WebSearchFn = (
  query: string,
  options: { readonly limit: number; readonly signal?: AbortSignal },
) => Promise<readonly WebHit[]>

/** A clock the limiters read, so tests control time. */
export interface SocialClock {
  now(): number
  sleep(ms: number, signal?: AbortSignal): Promise<void>
}

export const systemClock: SocialClock = {
  now: () => Date.now(),
  sleep: (ms, signal) =>
    new Promise((resolve, reject) => {
      if (signal?.aborted === true) {
        reject(abortReason(signal))
        return
      }
      const onAbort = (): void => {
        clearTimeout(timer)
        reject(abortReason(signal))
      }
      const timer = setTimeout(() => {
        signal?.removeEventListener('abort', onAbort)
        resolve()
      }, ms)
      signal?.addEventListener('abort', onAbort, { once: true })
    }),
}

function abortReason(signal: AbortSignal | undefined): Error {
  const reason: unknown = signal?.reason
  return reason instanceof Error ? reason : new Error('aborted')
}

export const SOURCE_IDS = ['hn', 'reddit', 'youtube', 'x'] as const
export const SourceIdSchema = z.enum(SOURCE_IDS)
export type SourceId = z.infer<typeof SourceIdSchema>

/** One post, thread, video or comment from a social source. */
export const SocialItemSchema = z.strictObject({
  source: SourceIdSchema,
  id: z.string().min(1),
  url: z.string().min(1),
  title: z.string(),
  /** A short excerpt of the body (or the transcript for a video). */
  text: z.string(),
  author: z.string().optional(),
  /** Points, upvotes, or views for a video. */
  score: z.number().optional(),
  comments: z.number().optional(),
  /** ISO 8601. */
  createdAt: z.string().optional(),
  /** The discussion itself (the HN item page, the Reddit thread, the video page, the post). */
  threadUrl: z.string().min(1),
  /** Which route produced it, for example `json`, `rss`, `search`. */
  via: z.string().optional(),
  transcript: z.string().optional(),
  /** A caveat worth showing, for example that a transcript was unavailable. */
  note: z.string().optional(),
})
export type SocialItem = Readonly<z.infer<typeof SocialItemSchema>>

/** Build a validated, frozen item. `undefined` fields are dropped. */
export function buildItem(fields: Record<string, unknown>): SocialItem {
  const defined = Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined))
  return Object.freeze(SocialItemSchema.parse(defined))
}

export interface SourceQuery {
  readonly since?: Date
  readonly limit: number
  readonly signal?: AbortSignal
}

export interface SocialSource {
  readonly id: SourceId
  search(query: string, options: SourceQuery): Promise<readonly SocialItem[]>
}

/** A source could not answer by any of its routes. */
export class SourceFailure extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'SourceFailure'
  }
}

export interface SourceReport {
  readonly source: SourceId
  readonly status: 'ok' | 'failed' | 'disabled'
  readonly count: number
  readonly requests: number
  /** The hosts that were fetched (search-engine routes are listed as `web search`). */
  readonly contacted: readonly string[]
  readonly detail?: string
}

export interface ScoredItem {
  readonly item: SocialItem
  readonly score: number
  readonly relevance: number
  readonly engagement: number
  readonly recency: number
}

export interface Cluster {
  readonly label: string
  readonly items: readonly ScoredItem[]
  readonly sources: readonly SourceId[]
  readonly score: number
}

export interface SocialResult {
  readonly query: string
  readonly clusters: readonly Cluster[]
  readonly reports: readonly SourceReport[]
  readonly requests: number
}
