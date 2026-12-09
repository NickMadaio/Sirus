import { describe, expect, it } from 'vitest'
import { nullTraceSink, type ToolContext } from '@sirus/contracts'
import {
  fakeClock,
  fakeFetch,
  NOW,
  recordedHandler,
  status,
  webSearchSpy,
} from './__fixtures__/fixtures.js'
import { createSocialSearch } from './search.js'
import { createSocialSearchTool, resolveSince, SocialSearchInput } from './tool.js'

const ctx: ToolContext = {
  signal: new AbortController().signal,
  turnId: 't',
  callId: 'c',
  cwd: '/work',
  trace: nullTraceSink,
}

function toolWith(routes = {}, x = false) {
  const clock = fakeClock()
  const net = fakeFetch(clock, recordedHandler(routes))
  const spy = webSearchSpy()
  const social = createSocialSearch({
    fetch: net.fetch,
    webSearch: spy.webSearch,
    clock,
    x: { enabled: x },
  })
  return { tool: createSocialSearchTool(social, clock), net }
}

describe('social_search tool', () => {
  it('is auto-tier, external and has a model-facing schema', () => {
    const { tool } = toolWith()
    expect([tool.spec.name, tool.tier, tool.sideEffects]).toEqual([
      'social_search',
      'auto',
      'external',
    ])
    expect(tool.spec.parameters).toMatchObject({ required: ['query'] })
    expect(tool.spec.description.split(' ').length).toBeLessThanOrEqual(30)
  })

  it('returns numbered, clustered results with URLs and a sources-contacted line, marked untrusted', async () => {
    const { tool, net } = toolWith()
    const result = await tool.run(tool.inputSchema.parse({ query: 'local llm tool calling' }), ctx)
    expect(result.ok).toBe(true)
    expect(result.untrusted).toBe(true)
    expect(result.content).toMatch(/^Social search for "local llm tool calling":/)
    expect(result.content).toMatch(/Theme 1: .+\(.+\)/)
    expect(result.content).toMatch(/\[1\] .+\n\s+Hacker News|\[1\] .+\n\s+Reddit/)
    expect(result.content).toContain('https://news.ycombinator.com/item?id=41000001')
    expect(result.content).toContain('note: Transcript unavailable')
    const last = result.content.split('\n').at(-1) ?? ''
    expect(last).toMatch(/^Sources contacted: Hacker News \[hn\.algolia\.com\]/)
    expect(last).toContain('YouTube [web search, www.youtube.com]')
    expect(net.calls.length).toBeGreaterThan(0)
  })

  it('shows X as off in the sources line', async () => {
    const { tool } = toolWith()
    const result = await tool.run(
      tool.inputSchema.parse({ query: 'q tool', sources: ['x', 'hn'] }),
      ctx,
    )
    expect(result.content).toContain('X (off)')
  })

  it('honours the limit', async () => {
    const { tool } = toolWith()
    const result = await tool.run(
      tool.inputSchema.parse({ query: 'local llm tool calling', limit: 2 }),
      ctx,
    )
    expect(result.content.match(/^\[\d+\]/gm)).toHaveLength(2)
  })

  it('says so when nothing is found', async () => {
    const empty = JSON.stringify({ hits: [] })
    const { tool } = toolWith({
      hn: { status: 200, body: empty },
      hnComments: { status: 200, body: empty },
    })
    const result = await tool.run(tool.inputSchema.parse({ query: 'zzz', sources: ['hn'] }), ctx)
    expect(result.ok).toBe(true)
    expect(result.content).toContain('No threads found')
  })

  it('returns a tool error when no source answers', async () => {
    const { tool } = toolWith({ hn: status(500) })
    const result = await tool.run(tool.inputSchema.parse({ query: 'q', sources: ['hn'] }), ctx)
    expect(result.ok).toBe(false)
    expect(result.content).toContain('failed')
  })

  it('validates input', () => {
    expect(SocialSearchInput.safeParse({ query: '' }).success).toBe(false)
    expect(SocialSearchInput.safeParse({ query: 'a', since: 'last tuesday-ish' }).success).toBe(
      false,
    )
    expect(SocialSearchInput.safeParse({ query: 'a', sources: ['myspace'] }).success).toBe(false)
    expect(SocialSearchInput.parse({ query: 'a' })).toMatchObject({ since: 'month', limit: 10 })
  })

  it('resolves since as a range or a date', () => {
    expect(resolveSince('week', NOW).getTime()).toBe(NOW - 7 * 86_400_000)
    expect(resolveSince('2026-11-01', NOW).toISOString()).toBe('2026-11-01T00:00:00.000Z')
  })
})
