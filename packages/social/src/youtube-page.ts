import { z } from 'zod'
import { normalizeHost } from './urls.js'

const MARKER = /ytInitialPlayerResponse\s*=\s*/
const MAX_JSON_CHARS = 1_500_000

/** The JSON object that starts at `start` in `text`, found by matching braces outside strings. */
export function sliceJsonObject(text: string, start: number): string | undefined {
  let depth = 0
  let inString = false
  const end = Math.min(text.length, start + MAX_JSON_CHARS)
  for (let i = start; i < end; i += 1) {
    const ch = text[i]
    if (inString) {
      if (ch === '\\') i += 1
      else if (ch === '"') inString = false
    } else if (ch === '"') inString = true
    else if (ch === '{') depth += 1
    else if (ch === '}') {
      depth -= 1
      if (depth === 0) return text.slice(start, i + 1)
    }
  }
  return undefined
}

const TrackSchema = z.looseObject({
  baseUrl: z.string().min(1),
  languageCode: z.string().optional(),
  kind: z.string().optional(),
})

const PlayerSchema = z.looseObject({
  videoDetails: z
    .looseObject({
      title: z.string().optional(),
      author: z.string().optional(),
      viewCount: z.string().optional(),
      shortDescription: z.string().optional(),
    })
    .optional(),
  microformat: z
    .looseObject({
      playerMicroformatRenderer: z
        .looseObject({ publishDate: z.string().optional(), uploadDate: z.string().optional() })
        .optional(),
    })
    .optional(),
  captions: z
    .looseObject({
      playerCaptionsTracklistRenderer: z
        .looseObject({ captionTracks: z.array(TrackSchema).optional() })
        .optional(),
    })
    .optional(),
})

export interface WatchPage {
  readonly title?: string
  readonly author?: string
  readonly views?: number
  readonly description?: string
  readonly publishedAt?: string
  readonly captionUrl?: string
}

type Track = z.infer<typeof TrackSchema>

/** Prefer a human English track, then any English one, then the first. */
function pickTrack(tracks: readonly Track[]): Track | undefined {
  const english = tracks.filter((t) => (t.languageCode ?? '').startsWith('en'))
  return english.find((t) => t.kind !== 'asr') ?? english[0] ?? tracks[0]
}

/** What the watch page says about the video and where its captions live; undefined if unreadable. */
export function parseWatchPage(html: string): WatchPage | undefined {
  const marker = MARKER.exec(html)
  if (marker === null) return undefined
  const json = sliceJsonObject(html, marker.index + marker[0].length)
  if (json === undefined) return undefined
  const parsed = PlayerSchema.safeParse(safeJson(json))
  if (!parsed.success) return undefined
  const details = parsed.data.videoDetails
  const format = parsed.data.microformat?.playerMicroformatRenderer
  const track = pickTrack(
    parsed.data.captions?.playerCaptionsTracklistRenderer?.captionTracks ?? [],
  )
  const views = details?.viewCount === undefined ? Number.NaN : Number(details.viewCount)
  const date = format?.publishDate ?? format?.uploadDate
  return {
    ...(details?.title === undefined ? {} : { title: details.title }),
    ...(details?.author === undefined ? {} : { author: details.author }),
    ...(Number.isFinite(views) ? { views } : {}),
    ...(details?.shortDescription === undefined ? {} : { description: details.shortDescription }),
    ...(date === undefined ? {} : { publishedAt: date }),
    ...(track === undefined ? {} : { captionUrl: track.baseUrl }),
  }
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

const VIDEO_ID = /^[\w-]{6,20}$/

/** The watch-page URL for a video id, built with URL so the id cannot add parts. */
export function watchUrl(id: string): string {
  const url = new URL('https://www.youtube.com/watch')
  url.searchParams.set('v', id)
  return url.toString()
}

/** The video id from a watch, short, shorts or embed URL; undefined unless it looks like an id. */
export function videoIdOf(raw: string): string | undefined {
  try {
    const url = new URL(raw)
    const host = normalizeHost(url.hostname).replace(/^(www|m)\./, '')
    let candidate: string | undefined
    if (host === 'youtu.be') candidate = url.pathname.slice(1)
    else if (host !== 'youtube.com') candidate = undefined
    else if (url.pathname === '/watch') candidate = url.searchParams.get('v') ?? undefined
    else candidate = /^\/(?:shorts|embed)\/([^/]+)\/?$/.exec(url.pathname)?.[1]
    return candidate !== undefined && VIDEO_ID.test(candidate) ? candidate : undefined
  } catch {
    return undefined
  }
}
