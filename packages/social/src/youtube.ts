import { parseTranscript } from './transcript.js'
import type { Transport } from './transport.js'
import { hostOf, isHostOrSubdomain } from './urls.js'
import { parseWatchPage, videoIdOf, type WatchPage } from './youtube-page.js'
import {
  buildItem,
  SourceFailure,
  type SocialItem,
  type SocialSource,
  type WebHit,
} from './types.js'

/** Transcripts are fetched for this many top videos per query; the rest are listed without one. */
export const MAX_TRANSCRIPTS = 3
const MAX_TRANSCRIPT_CHARS = 6000
const NO_TRANSCRIPT = 'Transcript unavailable (no captions, or YouTube did not serve them).'

interface Candidate {
  readonly id: string
  readonly hit: WebHit
}

function candidates(hits: readonly WebHit[]): readonly Candidate[] {
  const seen = new Set<string>()
  return hits.flatMap((hit) => {
    const id = videoIdOf(hit.url)
    if (id === undefined || seen.has(id)) return []
    seen.add(id)
    return [{ id, hit }]
  })
}

async function fetchTranscript(
  transport: Transport,
  page: WatchPage | undefined,
): Promise<string | undefined> {
  const url = page?.captionUrl
  const host = url === undefined ? undefined : hostOf(url)
  if (url === undefined || host === undefined || !isHostOrSubdomain(host, 'youtube.com')) {
    return undefined
  }
  const response = await transport.get(url, { Accept: 'text/xml, application/xml' })
  if (!response.ok) return undefined
  const text = parseTranscript(response.text)
  return text === '' ? undefined : text.slice(0, MAX_TRANSCRIPT_CHARS)
}

function toItem(
  candidate: Candidate,
  page: WatchPage | undefined,
  transcript: string | undefined,
): SocialItem {
  const watch = `https://www.youtube.com/watch?v=${candidate.id}`
  const excerpt = transcript ?? page?.description ?? candidate.hit.snippet
  return buildItem({
    source: 'youtube',
    id: candidate.id,
    url: watch,
    title: page?.title ?? candidate.hit.title.replace(/\s+-\s+YouTube$/i, ''),
    text: excerpt.slice(0, 500),
    author: page?.author,
    score: page?.views,
    createdAt: page?.publishedAt ?? candidate.hit.publishedAt,
    threadUrl: watch,
    via: transcript === undefined ? 'search' : 'transcript',
    transcript,
    note: transcript === undefined ? NO_TRANSCRIPT : undefined,
  })
}

async function enrich(transport: Transport, candidate: Candidate): Promise<SocialItem> {
  const response = await transport.get(`https://www.youtube.com/watch?v=${candidate.id}`, {
    Accept: 'text/html',
  })
  const page = response.ok ? parseWatchPage(response.text) : undefined
  return toItem(candidate, page, await fetchTranscript(transport, page))
}

/** YouTube: videos found by web search, transcripts read best effort from the watch page. */
export function createYoutubeSource(transport: Transport): SocialSource {
  return {
    id: 'youtube',
    async search(query, { limit }) {
      const hits = await transport.webSearch(`site:youtube.com ${query}`, limit)
      const found = candidates(hits).slice(0, limit)
      if (found.length === 0) throw new SourceFailure('No YouTube videos found by web search')
      const items: SocialItem[] = []
      for (const [index, candidate] of found.entries()) {
        items.push(
          index < MAX_TRANSCRIPTS
            ? await enrich(transport, candidate)
            : toItem(candidate, undefined, undefined),
        )
      }
      return items
    },
  }
}
