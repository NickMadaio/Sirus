import { afterEach, describe, expect, it, vi } from 'vitest'
import type { SearchToolsInfo } from '@sirus/app-api'
import { startTestServer, until, type TestServer } from './testing/harness.js'

let t: TestServer | undefined
afterEach(async () => {
  await t?.stop()
  t = undefined
})

describe('the search tools routes', () => {
  it('start out missing, with the switch from settings, and download nothing', async () => {
    const searchToolsFetch = vi.fn(() => Promise.resolve(new Response('', { status: 200 })))
    t = await startTestServer({ searchToolsFetch })
    expect(await t.client.searchTools.info()).toEqual({ status: 'missing', enabled: true })
    expect(searchToolsFetch).not.toHaveBeenCalled()
  })

  it('install answers at once and streams the outcome as search-tools-status', async () => {
    const urls: string[] = []
    const searchToolsFetch = (url: string): Promise<Response> => {
      urls.push(url)
      return Promise.resolve(new Response('', { status: 503 }))
    }
    t = await startTestServer({ searchToolsFetch, heartbeatMs: 30 })
    const seen: SearchToolsInfo[] = []
    const close = t.client.stream(
      () => undefined,
      () => undefined,
      { onSearchToolsStatus: (info) => seen.push(info) },
    )
    await until(() => t?.core.subscriberCount() === 1)
    const started = await t.client.searchTools.install()
    expect(started.status).toBe('downloading')
    await until(() => seen.some((info) => info.status === 'error'))
    expect(seen.map((info) => info.status)).toContain('downloading')
    expect((await t.client.searchTools.info()).error).toMatch(/download failed/)
    expect(urls[0]).toMatch(/astral-sh\/uv\/releases\/download/)
    close()
  })

  it('removes the tools and goes back to missing', async () => {
    t = await startTestServer()
    await t.client.searchTools.install()
    await t.searchToolsManager.settled()
    expect(await t.client.searchTools.remove()).toEqual({ status: 'missing', enabled: true })
  })
})
