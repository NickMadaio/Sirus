import type { Transport } from './transport.js'
import { mapValid } from './dates.js'
import { hostOf, httpUrl, isXHost } from './urls.js'
import {
  buildItem,
  SourceFailure,
  type SocialItem,
  type SocialSource,
  type WebHit,
} from './types.js'

/**
 * X (Twitter), opt-in. Step one of D-12: a `site:x.com` search through the injected web search.
 * Nothing here fetches x.com or twitter.com; the post text is whatever the search snippet shows.
 */
function postFromHit(hit: WebHit): SocialItem | undefined {
  const host = hostOf(hit.url)
  const match = /^\/([\w]{1,15})\/status\/(\d+)/.exec(safePath(hit.url))
  if (
    host === undefined ||
    httpUrl(hit.url) === undefined ||
    !isXHost(host) ||
    match?.[2] === undefined
  ) {
    return undefined
  }
  const snippet = hit.snippet.replace(/\s+/g, ' ').trim()
  return buildItem({
    source: 'x',
    id: match[2],
    url: hit.url,
    title: (snippet === '' ? hit.title : snippet).slice(0, 120),
    text: snippet === '' ? hit.title : snippet,
    author: match[1],
    createdAt: hit.publishedAt,
    threadUrl: hit.url,
    via: 'search',
  })
}

function safePath(raw: string): string {
  try {
    return new URL(raw).pathname
  } catch {
    return ''
  }
}

export function createXSource(transport: Transport): SocialSource {
  return {
    id: 'x',
    async search(query, { limit }) {
      const hits = await transport.webSearch(`site:x.com ${query}`, limit)
      const posts = mapValid(hits, postFromHit)
      if (posts.length === 0) throw new SourceFailure('No X posts found by web search')
      return posts.slice(0, limit)
    },
  }
}
