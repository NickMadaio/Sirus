import { z } from 'zod'
import { parseRedditFeed } from './reddit-feed.js'
import type { Transport } from './transport.js'
import { isoFromSeconds, mapValid } from './dates.js'
import { hostOf, httpUrl, isHostOrSubdomain } from './urls.js'
import {
  buildItem,
  SourceFailure,
  type SocialItem,
  type SocialSource,
  type SourceQuery,
  type WebHit,
} from './types.js'

const BASE = 'https://www.reddit.com'
const DAY_MS = 86_400_000

const PostSchema = z.looseObject({
  id: z.string().min(1),
  title: z.string(),
  selftext: z.string().nullish(),
  author: z.string().nullish(),
  score: z.number().nullish(),
  num_comments: z.number().nullish(),
  created_utc: z.number().nullish(),
  permalink: z.string().min(1),
  url: z.string().nullish(),
  subreddit: z.string().nullish(),
})
const ChildSchema = z.looseObject({ data: PostSchema })
const ListingSchema = z.looseObject({
  data: z.looseObject({ children: z.array(z.unknown()) }),
})

/** Reddit's `t` window: the smallest one that covers `since`. */
export function timeWindow(since: Date | undefined, now: number): string {
  if (since === undefined) return 'month'
  const age = now - since.getTime()
  if (age <= DAY_MS) return 'day'
  if (age <= 7 * DAY_MS) return 'week'
  if (age <= 31 * DAY_MS) return 'month'
  return age <= 366 * DAY_MS ? 'year' : 'all'
}

function queryString(query: string, limit: number, t: string): string {
  return new URLSearchParams({ q: query, sort: 'relevance', t, limit: String(limit) }).toString()
}

/** The thread URL for a permalink, only when it is a `/r/` or `/user/` path that stays on Reddit. */
function threadUrlOf(permalink: string): string | undefined {
  if (!/^\/(?:r|user)\//.test(permalink)) return undefined
  const url = new URL(permalink, BASE)
  return url.origin === BASE ? url.toString() : undefined
}

function fromPost(post: z.infer<typeof PostSchema>): SocialItem | undefined {
  const thread = threadUrlOf(post.permalink)
  if (thread === undefined) return undefined
  const link = httpUrl(post.url)
  const external = link !== undefined && !link.startsWith(BASE) ? link : thread
  return buildItem({
    source: 'reddit',
    id: post.id,
    url: external,
    title: post.title,
    text: (post.selftext ?? '').slice(0, 500),
    author: post.author ?? undefined,
    score: post.score ?? undefined,
    comments: post.num_comments ?? undefined,
    createdAt: isoFromSeconds(post.created_utc),
    threadUrl: thread,
    via: 'json',
  })
}

async function viaJson(
  transport: Transport,
  qs: string,
): Promise<readonly SocialItem[] | undefined> {
  const response = await transport.get(`${BASE}/search.json?${qs}`, { Accept: 'application/json' })
  if (!response.ok) return undefined
  try {
    const listing = ListingSchema.parse(JSON.parse(response.text))
    return mapValid(listing.data.children, (child) => {
      const parsed = ChildSchema.safeParse(child)
      return parsed.success ? fromPost(parsed.data.data) : undefined
    })
  } catch {
    return undefined
  }
}

async function viaRss(
  transport: Transport,
  qs: string,
): Promise<readonly SocialItem[] | undefined> {
  const response = await transport.get(`${BASE}/search.rss?${qs}`, {
    Accept: 'application/atom+xml, application/rss+xml, text/xml',
  })
  if (!response.ok) return undefined
  const items = parseRedditFeed(response.text)
  return items.length === 0 ? undefined : items
}

function threadFromHit(hit: WebHit): SocialItem | undefined {
  const host = hostOf(hit.url)
  const match = /\/comments\/([a-z0-9]+)/i.exec(hit.url)
  if (
    host === undefined ||
    httpUrl(hit.url) === undefined ||
    !isHostOrSubdomain(host, 'reddit.com') ||
    match?.[1] === undefined
  ) {
    return undefined
  }
  return buildItem({
    source: 'reddit',
    id: match[1],
    url: hit.url,
    title: hit.title.replace(/\s*:\s*r\/\w+$/i, '').trim(),
    text: hit.snippet.slice(0, 500),
    createdAt: hit.publishedAt,
    threadUrl: hit.url,
    via: 'search',
  })
}

async function viaSearch(
  transport: Transport,
  query: string,
  limit: number,
): Promise<readonly SocialItem[] | undefined> {
  const hits = await transport.webSearch(`site:reddit.com ${query}`, limit)
  const items = mapValid(hits, threadFromHit)
  return items.length === 0 ? undefined : items
}

/** Reddit: the public JSON, then the RSS feed, then a `site:reddit.com` search. 429/403 fall through. */
export function createRedditSource(transport: Transport, now: () => number): SocialSource {
  return {
    id: 'reddit',
    async search(query, { since, limit }: SourceQuery) {
      const qs = queryString(query, limit, timeWindow(since, now()))
      const json = await viaJson(transport, qs)
      if (json !== undefined) return json.slice(0, limit)
      const rss = await viaRss(transport, qs)
      if (rss !== undefined) return rss.slice(0, limit)
      const search = await viaSearch(transport, query, limit)
      if (search !== undefined) return search.slice(0, limit)
      throw new SourceFailure('Reddit JSON, RSS and site: search all failed')
    },
  }
}
