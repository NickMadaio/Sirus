import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { BrowserInfo } from '@sirus/app-api'
import { MOCK_BROWSER_VERSION, createMockBrowser } from './mock-browser.js'

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

describe('the mock browser', () => {
  it('refuses to install while the setting is off', async () => {
    const mock = createMockBrowser(() => false)
    await expect(mock.client.install()).rejects.toMatchObject({
      status: 409,
      code: 'browser_disabled',
    })
    expect(await mock.client.info()).toEqual({ status: 'missing', enabled: false })
  })

  it('downloads with progress, then is ready, and install again changes nothing', async () => {
    const mock = createMockBrowser(() => true)
    const seen: BrowserInfo[] = []
    const stop = mock.onStatus((info) => seen.push(info))
    const started = await mock.client.install()
    expect(started.status).toBe('downloading')
    await vi.advanceTimersByTimeAsync(5_000)
    expect(seen.at(-1)).toEqual({ status: 'ready', enabled: true, version: MOCK_BROWSER_VERSION })
    const received = seen.flatMap((s) =>
      s.progress === undefined ? [] : [s.progress.receivedBytes],
    )
    expect(received).toEqual([...received].sort((a, b) => a - b))
    const count = seen.length
    await mock.client.install()
    expect(seen).toHaveLength(count)
    stop()
    await mock.client.remove()
    expect(seen).toHaveLength(count)
  })

  it('removes: a download stops and the state is missing again', async () => {
    const mock = createMockBrowser(() => true)
    await mock.client.install()
    await vi.advanceTimersByTimeAsync(900)
    expect(await mock.client.remove()).toEqual({ status: 'missing', enabled: true })
    await vi.advanceTimersByTimeAsync(5_000)
    expect((await mock.client.info()).status).toBe('missing')
  })
})
