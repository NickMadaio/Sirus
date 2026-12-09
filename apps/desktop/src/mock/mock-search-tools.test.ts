import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SearchToolsInfo } from '@sirus/app-api'
import { MOCK_SEARCH_TOOLS_VERSION, createMockSearchTools } from './mock-search-tools.js'

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

describe('the mock search tools', () => {
  it('downloads with progress, then is ready, and install again changes nothing', async () => {
    const mock = createMockSearchTools(() => true)
    const seen: SearchToolsInfo[] = []
    const stop = mock.onStatus((info) => seen.push(info))
    expect((await mock.client.install()).status).toBe('downloading')
    await vi.advanceTimersByTimeAsync(5_000)
    expect(seen.at(-1)).toEqual({
      status: 'ready',
      enabled: true,
      version: MOCK_SEARCH_TOOLS_VERSION,
    })
    const count = seen.length
    await mock.client.install()
    expect(seen).toHaveLength(count)
    stop()
    await mock.client.remove()
    expect(seen).toHaveLength(count)
  })

  it('removes: a download stops and the state is missing again', async () => {
    const mock = createMockSearchTools(() => false)
    await mock.client.install()
    await vi.advanceTimersByTimeAsync(500)
    expect(await mock.client.remove()).toEqual({ status: 'missing', enabled: false })
    await vi.advanceTimersByTimeAsync(5_000)
    expect((await mock.client.info()).status).toBe('missing')
  })
})
