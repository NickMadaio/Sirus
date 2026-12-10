import { describe, expect, it } from 'vitest'
import { createPageReader } from './page-reader.js'

/** Live check against the real network. Runs only with SIRUS_LIVE_WEB=1. */
describe.skipIf(process.env.SIRUS_LIVE_WEB !== '1')('live web', () => {
  it('reads one page', { timeout: 60_000 }, async () => {
    const reader = createPageReader({ fetch: (url, init) => fetch(url, init) })
    const page = await reader.read('https://developer.mozilla.org/en-US/docs/Web/HTTP')
    expect(page.verdict).toBe('ok')
    expect(page.markdown.length).toBeGreaterThan(500)
  })
})
