import { describe, expect, it } from 'vitest'
import { createSocialSearch } from './search.js'

const LIVE = process.env.SIRUS_LIVE_SOCIAL === '1'

/** One polite request each to HN and Reddit's public JSON. Run with SIRUS_LIVE_SOCIAL=1. */
describe.skipIf(!LIVE)('live social search', () => {
  it('asks Hacker News and Reddit one question each', async () => {
    const social = createSocialSearch({ fetch: globalThis.fetch.bind(globalThis) })
    const hn = await social.search('local llm tool calling', { sources: ['hn'], limit: 10 })
    const reddit = await social.search('local llm tool calling', { sources: ['reddit'], limit: 10 })
    const count = (r: typeof hn) => r.clusters.reduce((n, c) => n + c.items.length, 0)
    // Reported on stderr-free channel: assertions carry the counts in their messages.
    expect(hn.reports[0]?.status, `hn: ${count(hn)} items`).toBe('ok')
    expect(count(hn)).toBeGreaterThan(0)
    expect(reddit.reports[0], `reddit: ${count(reddit)} items`).toBeDefined()
    process.stdout.write(
      `LIVE hn=${count(hn)} (${hn.requests} req) reddit=${count(reddit)} (${reddit.reports[0]?.status}, ${reddit.requests} req)\n`,
    )
  }, 60_000)
})
