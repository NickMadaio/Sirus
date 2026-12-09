import { z } from 'zod'
import { parseRedditFeed } from './reddit-feed.js'
import type { Transport } from './transport.js'
import { hostOf, isHostOrSubdomain } from './urls.js'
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
const ListingSchema = z.looseObject({
  data: z.looseObject({ children: z.array(z.looseObject({ data: PostSchema })) }),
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

function fromPost(post: z.infer<typeof PostSchema>): SocialItem {
  const thread = `${BASE}${post.permalink}`
  const external = post.url != null && !post.url.startsWith(BASE) ? post.url : thread
  return buildItem({
    source: 'reddit',
    id: post.id,
    url: external,
    title: post.title,
    text: (post.selftext ?? '').slice(0, 500),
    author: post.author ?? undefined,
    score: post.score ?? undefined,
    comments: post.num_comments ?? undefined,
    createdAt:
      post.created_utc == null ? undefined : new Date(post.created_utc * 1000).toISOString(),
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
    return listing.data.children.map((child) => fromPost(child.data))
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
  if (host === undefined || !isHostOrSubdomain(host, 'reddit.com') || match?.[1] === undefined) {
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
  const items = hits.map(threadFromHit).filter((item) => item !== undefined)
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
