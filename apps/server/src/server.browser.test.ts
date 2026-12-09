import { afterEach, describe, expect, it, vi } from 'vitest'
import type { BrowserInfo } from '@sirus/app-api'
import { startTestServer, until, type TestServer } from './testing/harness.js'

let t: TestServer | undefined
afterEach(async () => {
  await t?.stop()
  t = undefined
})

const enable = async (server: TestServer): Promise<void> => {
  await server.client.putSettings({
    ...(await server.client.settings()),
    browser: { enabled: true },
  })
}

describe('the browser routes', () => {
  it('start out missing and off, and settings carry the switch', async () => {
    t = await startTestServer()
    expect(await t.client.browser.info()).toEqual({ status: 'missing', enabled: false })
    expect((await t.client.settings()).browser).toBeUndefined()
    await enable(t)
    expect(await t.client.browser.info()).toEqual({ status: 'missing', enabled: true })
  })

  it('refuses to download while the setting is off, and fetches nothing', async () => {
    const browserFetch = vi.fn(() => Promise.resolve(new Response('', { status: 200 })))
    t = await startTestServer({ browserFetch })
    await expect(t.client.browser.install()).rejects.toMatchObject({
      status: 409,
      code: 'browser_disabled',
    })
    expect(browserFetch).not.toHaveBeenCalled()
  })

  it('starts the download once it is on, answers at once and streams the outcome', async () => {
    const browserFetch = vi.fn(() => Promise.resolve(new Response('', { status: 503 })))
    t = await startTestServer({ browserFetch, heartbeatMs: 30 })
    await enable(t)
    const seen: BrowserInfo[] = []
    const close = t.client.stream(
      () => undefined,
      () => undefined,
      { onBrowserStatus: (info) => seen.push(info) },
    )
    await until(() => t?.core.subscriberCount() === 1)
    const started = await t.client.browser.install()
    expect(started.status).toBe('downloading')
    expect(started.enabled).toBe(true)
    await until(() => seen.some((info) => info.status === 'error'))
    expect(seen.map((info) => info.status)).toContain('downloading')
    expect(seen.at(-1)).toMatchObject({ status: 'error', enabled: true })
    expect((await t.client.browser.info()).error).toMatch(/could not be read/)
    close()
  })

  it('removes the browser and goes back to missing', async () => {
    t = await startTestServer()
    await enable(t)
    await t.client.browser.install()
    await t.browserManager.settled()
    expect(await t.client.browser.remove()).toEqual({ status: 'missing', enabled: true })
  })
})
