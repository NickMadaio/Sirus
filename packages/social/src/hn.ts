import { z } from 'zod'
import { isoFromSeconds, mapValid } from './dates.js'
import { httpUrl } from './urls.js'
import { htmlToText } from './xml.js'
import type { Transport } from './transport.js'
import { buildItem, SourceFailure, type SocialItem, type SocialSource } from './types.js'

const ENDPOINT = 'https://hn.algolia.com/api/v1/search'

const HitSchema = z.looseObject({
  objectID: z.string().min(1),
  title: z.string().nullish(),
  url: z.string().nullish(),
  author: z.string().nullish(),
  points: z.number().nullish(),
  num_comments: z.number().nullish(),
  created_at_i: z.number().nullish(),
  story_text: z.string().nullish(),
  comment_text: z.string().nullish(),
  story_title: z.string().nullish(),
})
const ResponseSchema = z.looseObject({ hits: z.array(z.unknown()) })
type Hit = z.infer<typeof HitSchema>

export function searchUrl(query: string, tag: string, limit: number, since?: Date): string {
  const params = new URLSearchParams({ query, tags: tag, hitsPerPage: String(limit) })
  if (since !== undefined) {
    params.set('numericFilters', `created_at_i>${Math.floor(since.getTime() / 1000)}`)
  }
  return `${ENDPOINT}?${params.toString()}`
}

function toItem(hit: Hit, isComment: boolean): SocialItem {
  const thread = `https://news.ycombinator.com/item?id=${hit.objectID}`
  const body = htmlToText(hit.comment_text ?? hit.story_text ?? '')
  const title = isComment ? (hit.story_title ?? 'Comment') : (hit.title ?? '')
  return buildItem({
    source: 'hn',
    id: hit.objectID,
    url: isComment ? thread : (httpUrl(hit.url) ?? thread),
    title,
    text: body.slice(0, 500),
    author: hit.author ?? undefined,
    score: hit.points ?? undefined,
    comments: hit.num_comments ?? undefined,
    createdAt: isoFromSeconds(hit.created_at_i),
    threadUrl: thread,
    via: isComment ? 'algolia-comment' : 'algolia',
  })
}

async function fetchHits(transport: Transport, url: string): Promise<readonly Hit[] | undefined> {
  const response = await transport.get(url, { Accept: 'application/json' })
  if (!response.ok) return undefined
  try {
    const hits = ResponseSchema.parse(JSON.parse(response.text)).hits
    return mapValid(hits, (hit) => {
      const parsed = HitSchema.safeParse(hit)
      return parsed.success ? parsed.data : undefined
    })
  } catch {
    return undefined
  }
}

/** Hacker News through the Algolia API: stories first, then comments to fill a short list. */
export function createHnSource(transport: Transport): SocialSource {
  return {
    id: 'hn',
    async search(query, { since, limit }) {
      const stories = await fetchHits(transport, searchUrl(query, 'story', limit, since))
      if (stories === undefined) throw new SourceFailure('Hacker News did not answer')
      const items = mapValid(
        stories.filter((hit) => (hit.title ?? '') !== ''),
        (hit) => toItem(hit, false),
      )
      if (items.length >= Math.ceil(limit / 2)) return items.slice(0, limit)
      const comments = await fetchHits(transport, searchUrl(query, 'comment', limit, since))
      const extra = mapValid(comments ?? [], (hit) => toItem(hit, true))
      return [...items, ...extra].slice(0, limit)
    },
  }
}
