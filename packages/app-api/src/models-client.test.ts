import { describe, expect, it, vi } from 'vitest'
import { createAppClient } from './client.js'
import { FakeEventSource, fakeFetch } from './fixtures.js'
import { LoadModelBodySchema, PullModelBodySchema } from './model-schemas.js'

const base = { baseUrl: 'http://127.0.0.1:9', token: 'tok' }

describe('models client', () => {
  it('loads and pulls with POST bodies, and reads memory with GET', async () => {
    const { fetch, calls } = fakeFetch(200, { status: 'idle' })
    const client = createAppClient({ ...base, fetch })
    await client.pullInfo()
    await client.pullModel('qwen3.5:2b')
    expect(calls.map((c) => [c.init.method, c.url.replace(base.baseUrl, '')])).toEqual([
      ['GET', '/api/models/pull'],
      ['POST', '/api/models/pull'],
    ])
    expect(JSON.parse(calls[1]?.init.body as string)).toEqual({ model: 'qwen3.5:2b' })
  })

  it('cancels a download with DELETE on the pull path', async () => {
    const { fetch, calls } = fakeFetch(200, { status: 'idle' })
    const info = await createAppClient({ ...base, fetch }).cancelPull()
    expect(info).toEqual({ status: 'idle' })
    expect(calls.map((c) => [c.init.method, c.url.replace(base.baseUrl, '')])).toEqual([
      ['DELETE', '/api/models/pull'],
    ])
  })

  it('reports a refused load with its code', async () => {
    const { fetch } = fakeFetch(409, { error: { code: 'wont_fit', message: 'Too big.' } })
    await expect(
      createAppClient({ ...base, fetch }).loadModel({ model: 'big:70b' }),
    ).rejects.toMatchObject({ status: 409, code: 'wont_fit' })
  })

  it('passes pull-status frames on and skips bad ones', () => {
    FakeEventSource.instances = []
    const onPullStatus = vi.fn()
    createAppClient({ ...base, EventSourceImpl: FakeEventSource }).stream(vi.fn(), vi.fn(), {
      onPullStatus,
    })
    const source = FakeEventSource.instances[0]
    source?.emit(
      'pull-status',
      JSON.stringify({ status: 'pulling', model: 'a:1b', completedBytes: 1 }),
    )
    source?.emit('pull-status', JSON.stringify({ status: 'bogus' }))
    expect(onPullStatus).toHaveBeenCalledTimes(1)
  })
})

describe('model request bodies', () => {
  it('accepts a context only within bounds', () => {
    expect(LoadModelBodySchema.safeParse({ model: 'm', numCtx: 8192 }).success).toBe(true)
    expect(LoadModelBodySchema.safeParse({ model: 'm', numCtx: 1 }).success).toBe(false)
    expect(LoadModelBodySchema.safeParse({ model: '' }).success).toBe(false)
  })

  it('refuses a pull name that is a URL or a path', () => {
    expect(PullModelBodySchema.safeParse({ model: 'qwen3.5:2b' }).success).toBe(true)
    expect(PullModelBodySchema.safeParse({ model: 'https://x.test/m' }).success).toBe(false)
    expect(PullModelBodySchema.safeParse({ model: '../m' }).success).toBe(false)
  })
})
