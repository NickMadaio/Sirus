import { describe, expect, it } from 'vitest'
import type { TurnEvent } from '@sirus/contracts'
import { collectSources } from './sources.js'

let seq = 0
const base = () => ({ turnId: 't1', seq: (seq += 1), ts: '2026-12-10T00:00:00.000Z' })

const call = (callId: string, name: string, args: Record<string, string> = {}): TurnEvent => ({
  ...base(),
  type: 'tool.call',
  callId,
  name,
  label: name,
  args,
})

const done = (
  callId: string,
  links?: readonly { url: string; title?: string }[],
  status: 'ok' | 'error' = 'ok',
): TurnEvent => ({
  ...base(),
  type: 'tool.result',
  callId,
  status,
  summary: 'x',
  untrusted: true,
  durationMs: 1,
  ...(links === undefined ? {} : { links }),
})

const HF = 'https://huggingface.co/Qwen/Qwen3.5-9B'
const BLOG = 'https://qwen.ai/blog?id=qwen3.5'
const REDDIT = 'https://www.reddit.com/r/LocalLLaMA/comments/abc/qwen_35_released/'
const GH = 'https://github.com/QwenLM/Qwen3.5/releases'
const NEWS = 'https://news.example.com/qwen-35'

/** A realistic research turn: two searches, three pages read (one in the browser), one social search. */
const TURN: readonly TurnEvent[] = [
  call('s1', 'web_search', { query: 'qwen release notes' }),
  done('s1', [
    { url: BLOG, title: 'Qwen3.5 blog' },
    { url: HF, title: 'Qwen3.5-9B model card' },
    { url: NEWS, title: 'News: Qwen 3.5' },
  ]),
  call('r1', 'read_page', { url: HF }),
  done('r1'),
  call('s2', 'social_search', { query: 'qwen 3.5' }),
  done('s2', [{ url: REDDIT, title: 'Qwen 3.5 released' }]),
  call('b1', 'browser_open', { url: GH }),
  done('b1', [{ url: GH }]),
  call('b2', 'browser_read', {}),
  done('b2', [{ url: GH }]),
  call('r2', 'read_page', { url: BLOG }),
  done('r2'),
]

describe('collectSources with the answer', () => {
  it('keeps the numbers of the list the answer ends with, whatever the reading order', () => {
    const answer = [
      'Qwen3.5 ships a 9B model [1] with a long context [2]. People like it [3].',
      '',
      'Sources',
      `[1] Qwen3.5-9B - ${HF}`,
      `[2] Qwen blog - ${BLOG}`,
      `[3] r/LocalLLaMA thread: ${REDDIT}`,
      `[4] Releases - ${GH}`,
    ].join('\n')
    const sources = collectSources(TURN, { answer })
    expect(sources.map((s) => [s.n, s.location])).toEqual([
      [1, HF],
      [2, BLOG],
      [3, REDDIT],
      [4, GH],
    ])
    expect(sources[2]?.title).toBe('r/LocalLLaMA thread')
    expect(sources[0]).toMatchObject({ kind: 'web', callId: 'r1' })
  })

  it('maps bare citations to the search results, numbered across the turn', () => {
    const sources = collectSources(TURN, { answer: 'Blog says X [1]. Card says Y [2]. Also [5].' })
    expect(sources.map((s) => [s.n, s.location, s.title])).toEqual([
      [1, BLOG, 'Qwen3.5 blog'],
      [2, HF, 'Qwen3.5-9B model card'],
    ])
  })

  it('keeps counting through a second search, past pages read in between', () => {
    const events = [
      ...TURN,
      call('s3', 'web_search', { query: 'qwen benchmarks' }),
      done('s3', [
        { url: 'https://bench.example.com/a', title: 'Bench A' },
        { url: 'https://bench.example.com/b', title: 'Bench B' },
      ]),
    ]
    const sources = collectSources(events, { answer: 'Fast [4]. Accurate [5]. Old [3].' })
    expect(sources.map((s) => [s.n, s.location])).toEqual([
      [3, NEWS],
      [4, 'https://bench.example.com/a'],
      [5, 'https://bench.example.com/b'],
    ])
  })

  it('drops listed addresses no tool returned, and the reader title wins', () => {
    const answer = [
      `Claim [1] and [2].`,
      `[1] Invented - https://made.up/page`,
      `[2] Card - ${HF}`,
    ].join('\n')
    const sources = collectSources(TURN, {
      answer,
      titleFor: (url) => (url === HF ? 'Real title' : undefined),
    })
    expect(sources).toEqual([
      { n: 2, title: 'Real title', location: HF, kind: 'web', callId: 'r1' },
    ])
  })

  it('reads markdown links and numbered lists in the sources list', () => {
    const answer = `See [1].\n\n1. [Qwen blog](${BLOG})\n2. [Releases](${GH}).`
    expect(collectSources(TURN, { answer }).map((s) => [s.n, s.title])).toEqual([
      [1, 'Qwen blog'],
      [2, 'Releases'],
    ])
  })

  it('falls back to the pages that were read when the answer cites nothing', () => {
    expect(collectSources(TURN, { answer: 'No citations here.' }).map((s) => s.location)).toEqual([
      HF,
      GH,
      BLOG,
    ])
  })

  it('leaves out failed calls and lists a page once', () => {
    const events = [
      call('r1', 'read_page', { url: HF }),
      done('r1', undefined, 'error'),
      call('r2', 'read_page', { url: `${BLOG}#top` }),
      done('r2'),
      call('r3', 'read_page', { url: BLOG }),
      done('r3'),
    ]
    expect(collectSources(events, { answer: 'x [1]' }).map((s) => s.location)).toEqual([
      `${BLOG}#top`,
    ])
  })
})

describe('collectSources without the answer', () => {
  it('lists only pages read, in reading order, search results excluded', () => {
    expect(collectSources(TURN).map((s) => [s.n, s.location])).toEqual([
      [1, HF],
      [2, GH],
      [3, BLOG],
    ])
  })
})
