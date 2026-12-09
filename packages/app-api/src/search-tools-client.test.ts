import { describe, expect, it, vi } from 'vitest'
import { createAppClient } from './client.js'
import { FakeEventSource, fakeFetch } from './fixtures.js'
import { SearchToolsInfoSchema } from './search-tools-schemas.js'

const base = { baseUrl: 'http://127.0.0.1:9', token: 'tok' }

describe('search tools client', () => {
  it('reads the status, and starts and removes with POST and no body', async () => {
    const info = {
      status: 'downloading',
      enabled: true,
      progress: { phase: 'download', receivedBytes: 5, totalBytes: 10 },
    }
    const { fetch, calls } = fakeFetch(200, info)
    const { searchTools } = createAppClient({ ...base, fetch })
    expect((await searchTools.info()).progress?.receivedBytes).toBe(5)
    await searchTools.install()
    await searchTools.remove()
    expect(calls.map((c) => [c.init.method, c.url.replace(base.baseUrl, '')])).toEqual([
      ['GET', '/api/search/tools'],
      ['POST', '/api/search/tools/install'],
      ['POST', '/api/search/tools/remove'],
    ])
    expect(calls[1]?.init.body).toBeUndefined()
  })

  it('rejects a reply that is not in the shape', async () => {
    const { fetch } = fakeFetch(200, { status: 'maybe' })
    await expect(createAppClient({ ...base, fetch }).searchTools.info()).rejects.toMatchObject({
      code: 'invalid_response',
    })
  })

  it('passes search-tools-status frames to the handler and skips bad ones', () => {
    FakeEventSource.instances = []
    const onSearchToolsStatus = vi.fn()
    createAppClient({ ...base, EventSourceImpl: FakeEventSource }).stream(vi.fn(), vi.fn(), {
      onSearchToolsStatus,
    })
    const source = FakeEventSource.instances[0]
    const info = { status: 'ready', enabled: true, version: '0.13.13' }
    source?.emit('search-tools-status', JSON.stringify(info))
    source?.emit('search-tools-status', JSON.stringify({ status: 'nope' }))
    source?.emit('search-tools-status', '{bad')
    expect(onSearchToolsStatus).toHaveBeenCalledTimes(1)
    expect(SearchToolsInfoSchema.parse(onSearchToolsStatus.mock.calls[0]?.[0])).toEqual(info)
  })
})
