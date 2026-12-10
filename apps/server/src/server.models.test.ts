import { afterEach, describe, expect, it } from 'vitest'
import type { PullInfo } from '@sirus/app-api'
import { WontFitError } from '@sirus/runtime'
import { startTestServer, until, type TestServer } from './testing/harness.js'

let t: TestServer | undefined
afterEach(async () => {
  await t?.stop()
  t = undefined
})

describe('the memory and load routes', () => {
  it('serves the memory picture in the contract shape', async () => {
    t = await startTestServer()
    t.core.setMemory({
      totalBytes: 32,
      availableBytes: 10,
      gpuBudgetBytes: 20,
      marginBytes: 1,
      sirusBytes: 3,
      otherBytes: 4,
      loaded: [
        {
          name: 'a',
          sizeBytes: 3,
          vramBytes: 3,
          contextLength: 4096,
          expiresAt: '2026-12-09T10:00:00.000Z',
          owner: 'sirus',
        },
      ],
    })
    expect(await t.client.systemMemory()).toMatchObject({
      totalBytes: 32,
      loaded: [{ owner: 'sirus' }],
    })
  })

  it('loads a model and passes the context through', async () => {
    t = await startTestServer()
    expect(await t.client.loadModel({ model: 'small:2b', numCtx: 4096 })).toEqual({
      model: 'small:2b',
      numCtx: 4096,
      status: 'loaded',
    })
    expect(t.core.calls().at(-1)).toEqual({ method: 'loadModel', args: ['small:2b', 4096] })
  })

  it('answers 409 wont_fit with the reason when the model would not fit', async () => {
    t = await startTestServer()
    t.core.setLoadError(
      new WontFitError('big:70b needs about 50 GB, but only 3 GB is free.', 5, 3, []),
    )
    await expect(t.client.loadModel({ model: 'big:70b' })).rejects.toMatchObject({
      status: 409,
      code: 'wont_fit',
      message: expect.stringContaining('only 3 GB is free') as string,
    })
  })

  it('rejects a load body with no model', async () => {
    t = await startTestServer()
    const response = await t.request('/api/models/load', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({}),
    })
    expect(response.status).toBe(400)
  })
})

describe('the pull route', () => {
  it('starts the download, answers at once and streams progress to the end', async () => {
    t = await startTestServer({ heartbeatMs: 30 })
    t.core.setPull([
      { status: 'pulling manifest' },
      { status: 'pulling a', completedBytes: 5, totalBytes: 10 },
      { status: 'success' },
    ])
    const seen: PullInfo[] = []
    const close = t.client.stream(
      () => undefined,
      () => undefined,
      {
        onPullStatus: (info) => seen.push(info),
      },
    )
    await until(() => t?.core.subscriberCount() === 1)
    expect(await t.client.pullInfo()).toEqual({ status: 'idle' })
    const started = await t.client.pullModel('qwen3.5:2b')
    expect(started).toMatchObject({ status: 'pulling', model: 'qwen3.5:2b' })
    await until(() => seen.at(-1)?.status === 'done')
    expect(t.core.calls().at(-1)).toEqual({ method: 'pullModel', args: ['qwen3.5:2b'] })
    expect((await t.client.pullInfo()).status).toBe('done')
    close()
  })

  it('answers a cancel with where the download stands, idle when none runs', async () => {
    t = await startTestServer()
    expect(await t.client.cancelPull()).toEqual({ status: 'idle' })
  })

  it('refuses a name that is a URL or a path and asks the core nothing', async () => {
    t = await startTestServer()
    for (const model of ['https://evil.example/m', '../x', 'a/b']) {
      const response = await t.request('/api/models/pull', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ model }),
      })
      expect(response.status).toBe(400)
    }
    expect(t.core.calls().filter((c) => c.method === 'pullModel')).toEqual([])
  })

  it('reports a failed download in plain words', async () => {
    t = await startTestServer()
    t.core.setPull([new Error('boom: /secret/path')])
    await t.client.pullModel('x:1b')
    let info = await t.client.pullInfo()
    for (let i = 0; i < 100 && info.status !== 'error'; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 10))
      info = await t.client.pullInfo()
    }
    expect(info.status).toBe('error')
    expect(info.error).not.toContain('/secret')
  })
})
