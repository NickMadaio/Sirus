import { describe, expect, it } from 'vitest'
import { NOW } from './__fixtures__/fixtures.js'
import { clusterItems } from './cluster.js'
import { dedupeScored } from './dedupe.js'
import { engagementOf, rankItems, recencyOf, relevanceOf, scoreItem } from './scoring.js'
import { jaccard, shingles, stem, terms } from './terms.js'
import { buildItem, type SocialItem } from './types.js'
import { canonicalUrl, isXHost } from './urls.js'

const DAY = 86_400_000

function make(over: Record<string, unknown> = {}): SocialItem {
  return buildItem({
    source: 'hn',
    id: String(Math.random()),
    url: 'https://example.com/a',
    title: 'Local LLM tool calling',
    text: '',
    score: 100,
    comments: 50,
    createdAt: new Date(NOW - DAY).toISOString(),
    threadUrl: 'https://news.ycombinator.com/item?id=1',
    ...over,
  })
}

describe('canonicalUrl', () => {
  it.each([
    ['https://www.Example.com/a/?utm_source=x&b=2&a=1#frag', 'example.com/a?a=1&b=2'],
    ['https://old.reddit.com/r/x/comments/1/t/', 'reddit.com/r/x/comments/1/t'],
    ['https://twitter.com/u/status/5', 'x.com/u/status/5'],
    ['https://youtu.be/abc', 'youtube.com/watch?v=abc'],
    ['https://www.youtube.com/watch?v=abc&feature=share&t=9', 'youtube.com/watch?v=abc'],
    ['https://example.com/', 'example.com/'],
    ['Not A URL', 'not a url'],
  ])('%s', (input, expected) => {
    expect(canonicalUrl(input)).toBe(expected)
  })

  it('knows x hosts and their subdomains only', () => {
    expect([isXHost('x.com'), isXHost('mobile.twitter.com'), isXHost('notx.com')]).toEqual([
      true,
      true,
      false,
    ])
  })
})

describe('terms', () => {
  it('drops stopwords, stems and keeps technical tokens', () => {
    expect(terms('What are people saying about running GPT-4 models in C++?')).toEqual([
      'run',
      'gpt-4',
      'model',
      'c++',
    ])
    expect(stem('policies')).toBe('policy')
    expect(stem('class')).toBe('class')
  })

  it('computes Jaccard over shingles, with a short-text fallback', () => {
    expect(jaccard(shingles('a b c d'), shingles('a b c d'))).toBe(1)
    expect(jaccard(shingles('a b c d'), shingles('w x y z'))).toBe(0)
    expect(shingles('one two')).toEqual(new Set(['one', 'two']))
    expect(jaccard(new Set(), new Set())).toBe(0)
  })
})

describe('scoring', () => {
  it('scales engagement per source on a log scale, capped at 1', () => {
    expect(engagementOf(make({ score: 0, comments: 0 }))).toBe(0)
    expect(engagementOf(make({ score: undefined, comments: undefined }))).toBe(0.2)
    expect(engagementOf(make({ score: 10_000, comments: 0 }))).toBe(1)
    const hn = engagementOf(make({ score: 100, comments: 0 }))
    const yt = engagementOf(make({ source: 'youtube', score: 100 }))
    expect(hn).toBeGreaterThan(yt)
  })

  it('halves recency every 14 days and handles a missing date', () => {
    expect(recencyOf(make({ createdAt: new Date(NOW).toISOString() }), NOW)).toBeCloseTo(1)
    expect(recencyOf(make({ createdAt: new Date(NOW - 14 * DAY).toISOString() }), NOW)).toBeCloseTo(
      0.5,
    )
    expect(recencyOf(make({ createdAt: new Date(NOW + DAY).toISOString() }), NOW)).toBeCloseTo(1)
    expect(recencyOf(make({ createdAt: undefined }), NOW)).toBe(0.4)
    expect(recencyOf(make({ createdAt: 'garbage' }), NOW)).toBe(0.4)
  })

  it('weights a title match above a body match and gives an empty query full marks', () => {
    const q = terms('tool calling')
    const inTitle = relevanceOf(make({ title: 'Tool calling guide' }), q)
    const inBody = relevanceOf(make({ title: 'Guide', text: 'about tool calling' }), q)
    const transcript = relevanceOf(make({ title: 'Guide', transcript: 'tool calling' }), q)
    expect(inTitle).toBe(1)
    expect(inBody).toBeCloseTo(0.6)
    expect(transcript).toBeCloseTo(0.6)
    expect(relevanceOf(make({ title: 'Cast iron' }), q)).toBe(0)
    expect(relevanceOf(make(), [])).toBe(1)
  })

  it('ranks relevant, engaged, fresh items first and irrelevant ones last', () => {
    const items = [
      make({ id: 'irrelevant', title: 'Cooking with cast iron', score: 900, comments: 300 }),
      make({ id: 'old', createdAt: new Date(NOW - 60 * DAY).toISOString() }),
      make({ id: 'quiet', score: 2, comments: 0 }),
      make({ id: 'best' }),
      make({ id: 'partial', title: 'Local LLM news' }),
    ]
    const ranked = rankItems(items, 'local llm tool calling', NOW).map((s) => s.item.id)
    expect(ranked).toEqual(['best', 'old', 'quiet', 'partial', 'irrelevant'])
    expect(
      scoreItem(make({ title: 'Cooking with cast iron' }), 'local llm tool calling', NOW).score,
    ).toBe(0)
  })

  it('keeps input order for equal scores', () => {
    const items = [make({ id: 'a' }), make({ id: 'b' })]
    expect(rankItems(items, 'tool calling', NOW).map((s) => s.item.id)).toEqual(['a', 'b'])
  })
})

describe('dedupe', () => {
  const rank = (items: SocialItem[]) => rankItems(items, 'tool calling', NOW)

  it('drops a same-source repeat by canonical thread url and keeps the better one', () => {
    const a = make({
      id: 'a',
      threadUrl: 'https://www.reddit.com/r/x/comments/1/t/',
      source: 'reddit',
    })
    const b = make({
      id: 'b',
      threadUrl: 'https://old.reddit.com/r/x/comments/1/t?utm_source=z',
      source: 'reddit',
      score: 1,
      comments: 0,
    })
    expect(dedupeScored(rank([b, a])).map((s) => s.item.id)).toEqual(['a'])
  })

  it('drops near-duplicate titles within a source but not distinct ones', () => {
    const a = make({
      id: 'a',
      title: 'Local LLM tool calling that actually works with small models',
      threadUrl: 'https://n/1',
    })
    const b = make({
      id: 'b',
      title: 'Local LLM tool calling that actually works with small models!',
      threadUrl: 'https://n/2',
    })
    const c = make({
      id: 'c',
      title: 'Quantization hurts structured output',
      threadUrl: 'https://n/3',
    })
    expect(dedupeScored(rank([a, b, c])).map((s) => s.item.id)).toEqual(['a', 'c'])
  })

  it('keeps the same story on two platforms', () => {
    const a = make({ id: 'a', threadUrl: 'https://n/1' })
    const b = make({ id: 'b', source: 'reddit', threadUrl: 'https://r/1' })
    expect(dedupeScored(rank([a, b]))).toHaveLength(2)
  })
})

describe('clusterItems', () => {
  const query = 'local llm tool calling'

  it('joins items that share terms and splits unrelated ones', () => {
    const items = [
      make({ id: 'a', title: 'Qwen function calling benchmark results', url: 'https://n/1' }),
      make({
        id: 'b',
        source: 'reddit',
        title: 'Qwen function benchmark on Mac',
        url: 'https://n/2',
      }),
      make({ id: 'c', title: 'Grammar constrained decoding fixes JSON', url: 'https://n/3' }),
    ]
    const clusters = clusterItems(rankItems(items, query, NOW), query)
    expect(clusters).toHaveLength(2)
    const qwen = clusters.find((c) => c.items.length === 2)
    expect(qwen?.sources.toSorted()).toEqual(['hn', 'reddit'])
    expect(qwen?.label).toContain('qwen')
  })

  it('joins the same linked article shared on two platforms', () => {
    const items = [
      make({ id: 'a', title: 'Alpha story', url: 'https://example.com/post?utm_source=a' }),
      make({
        id: 'b',
        source: 'reddit',
        title: 'Completely different words',
        url: 'https://www.example.com/post',
      }),
    ]
    const clusters = clusterItems(rankItems(items, query, NOW), query)
    expect(clusters).toHaveLength(1)
    expect(clusters[0]?.sources).toEqual(['hn', 'reddit'])
  })

  it('labels a cluster with the query when no distinct terms remain, and orders by score', () => {
    const items = [
      make({ id: 'a', title: 'Local LLM tool calling', score: 1, comments: 0, url: 'https://n/1' }),
      make({
        id: 'b',
        title: 'Local LLM tool calling Qwen benchmark results table',
        score: 400,
        comments: 100,
        url: 'https://n/2',
      }),
    ]
    const clusters = clusterItems(rankItems(items, query, NOW), query)
    expect(clusters.map((c) => c.items[0]?.item.id)).toEqual(['b', 'a'])
    expect(clusters[1]?.label).toBe(query)
  })

  it('returns no clusters for no items', () => {
    expect(clusterItems([], query)).toEqual([])
  })
})
