import { describe, expect, it, vi } from 'vitest'
import { BrowserInfoSchema } from './browser-schemas.js'
import { createAppClient } from './client.js'
import { FakeEventSource, fakeFetch } from './fixtures.js'

const base = { baseUrl: 'http://127.0.0.1:9', token: 'tok' }

describe('browser client', () => {
  it('reads the status, and starts and removes with POST and no body', async () => {
    const info = {
      status: 'downloading',
      enabled: true,
      progress: { phase: 'download', receivedBytes: 5, totalBytes: 10 },
    }
    const { fetch, calls } = fakeFetch(200, info)
    const { browser } = createAppClient({ ...base, fetch })
    expect((await browser.info()).progress?.receivedBytes).toBe(5)
    await browser.install()
    await browser.remove()
    expect(calls.map((c) => [c.init.method, c.url.replace(base.baseUrl, '')])).toEqual([
      ['GET', '/api/browser'],
      ['POST', '/api/browser/install'],
      ['POST', '/api/browser/remove'],
    ])
    expect(calls[1]?.init.body).toBeUndefined()
  })

  it('rejects a reply that is not in the shape', async () => {
    const { fetch } = fakeFetch(200, { status: 'maybe' })
    await expect(createAppClient({ ...base, fetch }).browser.info()).rejects.toMatchObject({
      code: 'invalid_response',
    })
  })

  it('reports a refusal while the setting is off', async () => {
    const { fetch } = fakeFetch(409, {
      error: { code: 'browser_disabled', message: 'Turn it on.' },
    })
    await expect(createAppClient({ ...base, fetch }).browser.install()).rejects.toMatchObject({
      status: 409,
      code: 'browser_disabled',
    })
  })

  it('passes browser-status frames to the handler and skips bad ones', () => {
    FakeEventSource.instances = []
    const onBrowserStatus = vi.fn()
    createAppClient({ ...base, EventSourceImpl: FakeEventSource }).stream(vi.fn(), vi.fn(), {
      onBrowserStatus,
    })
    const source = FakeEventSource.instances[0]
    const info = { status: 'ready', enabled: true, version: '131.0.0.0' }
    source?.emit('browser-status', JSON.stringify(info))
    source?.emit('browser-status', JSON.stringify({ status: 'nope' }))
    source?.emit('browser-status', '{bad')
    expect(onBrowserStatus).toHaveBeenCalledTimes(1)
    expect(BrowserInfoSchema.parse(onBrowserStatus.mock.calls[0]?.[0])).toEqual(info)
  })
})
