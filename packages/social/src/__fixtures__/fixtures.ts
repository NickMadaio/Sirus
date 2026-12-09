import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { FetchFn, SocialClock, WebHit, WebSearchFn } from '../types.js'

export const NOW = 1_796_300_000_000

export function fixture(name: string): string {
  return readFileSync(fileURLToPath(new URL(name, import.meta.url)), 'utf8')
}

export interface FakeClock extends SocialClock {
  advance(ms: number): void
}

/** A clock whose `sleep` just moves time forward, so tests never wait. */
export function fakeClock(start = NOW): FakeClock {
  let t = start
  return {
    now: () => t,
    sleep: (ms) => {
      t += ms
      return Promise.resolve()
    },
    advance: (ms) => {
      t += ms
    },
  }
}

export interface Call {
  readonly url: string
  readonly at: number
  readonly headers: Readonly<Record<string, string>>
}

export type Reply = { readonly status: number; readonly body: string } | undefined
export type Handler = (url: string) => Reply

export interface FakeFetch {
  readonly fetch: FetchFn
  readonly calls: Call[]
  urls(): readonly string[]
}

/** A fetch that records each call's URL and the fake time it was made, and answers from `handler`. */
export function fakeFetch(clock: SocialClock, handler: Handler): FakeFetch {
  const calls: Call[] = []
  const fetch: FetchFn = (input, init) => {
    calls.push({
      url: input,
      at: clock.now(),
      headers: (init?.headers ?? {}) as Record<string, string>,
    })
    const reply = handler(input) ?? { status: 404, body: 'not found' }
    return Promise.resolve(new Response(reply.body, { status: reply.status }))
  }
  return { fetch, calls, urls: () => calls.map((c) => c.url) }
}

export const ok = (body: string): Reply => ({ status: 200, body })
export const status = (code: number): Reply => ({ status: code, body: '' })

export interface Routes {
  readonly hn?: Reply
  readonly hnComments?: Reply
  readonly redditJson?: Reply
  readonly redditRss?: Reply
  readonly watch?: Reply
  readonly transcript?: Reply
}

/** The recorded responses for every host the module talks to; `overrides` replace single routes. */
export function recordedHandler(overrides: Routes = {}): Handler {
  const defaults: Required<Routes> = {
    hn: ok(fixture('hn-search.json')),
    hnComments: ok(fixture('hn-comments.json')),
    redditJson: ok(fixture('reddit-search.json')),
    redditRss: ok(fixture('reddit-search.rss')),
    watch: ok(fixture('youtube-watch.txt')),
    transcript: ok(fixture('youtube-transcript.xml')),
  }
  const r = { ...defaults, ...overrides }
  return (url) => {
    if (url.includes('hn.algolia.com')) return url.includes('tags=comment') ? r.hnComments : r.hn
    if (url.includes('reddit.com/search.json')) return r.redditJson
    if (url.includes('reddit.com/search.rss')) return r.redditRss
    if (url.includes('vid00000002')) return ok(fixture('youtube-watch-nocaptions.txt'))
    if (url.includes('youtube.com/watch')) return r.watch
    if (url.includes('youtube.com/api/timedtext')) return r.transcript
    return undefined
  }
}

export const YOUTUBE_HITS: readonly WebHit[] = [
  {
    title: 'Local LLM tool calling explained - YouTube',
    url: 'https://www.youtube.com/watch?v=vid00000001',
    snippet: 'A walkthrough.',
  },
  { title: 'A channel page', url: 'https://www.youtube.com/@devchannel', snippet: 'not a video' },
  {
    title: 'Silent demo of tool calling - YouTube',
    url: 'https://youtu.be/vid00000002',
    snippet: 'No captions here.',
  },
]

export const REDDIT_HITS: readonly WebHit[] = [
  {
    title: 'Tool calling with local models : r/LocalLLaMA',
    url: 'https://www.reddit.com/r/LocalLLaMA/comments/zzz111/tool_calling_with_local_models/',
    snippet: 'Thread about tool calling with local llm setups.',
  },
  { title: 'r/LocalLLaMA', url: 'https://www.reddit.com/r/LocalLLaMA/', snippet: 'a subreddit' },
]

export const X_HITS: readonly WebHit[] = [
  {
    title: 'dev on X',
    url: 'https://x.com/someone/status/1900000000000000001',
    snippet: 'Local LLM tool calling finally works for me with qwen.',
  },
  { title: 'profile', url: 'https://x.com/someone', snippet: 'a profile, not a post' },
  {
    title: 'old tweet',
    url: 'https://twitter.com/other/status/1800000000000000002',
    snippet: 'Tool calling is flaky on small local models.',
  },
]

export interface WebSpy {
  readonly webSearch: WebSearchFn
  readonly queries: string[]
}

/** A web search that answers by the `site:` in the query and records every query. */
export function webSearchSpy(): WebSpy {
  const queries: string[] = []
  const webSearch: WebSearchFn = (query) => {
    queries.push(query)
    if (query.startsWith('site:youtube.com')) return Promise.resolve(YOUTUBE_HITS)
    if (query.startsWith('site:reddit.com')) return Promise.resolve(REDDIT_HITS)
    if (query.startsWith('site:x.com')) return Promise.resolve(X_HITS)
    return Promise.resolve([])
  }
  return { webSearch, queries }
}
