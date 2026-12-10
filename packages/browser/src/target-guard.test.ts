import { describe, expect, it } from 'vitest'
import { createCdpClient } from './cdp-client.js'
import { createFakeBrowser } from './fake-cdp.js'
import { createRequestGuard } from './request-guard.js'
import { guardTarget } from './target-guard.js'

const tick = () => new Promise((resolve) => setTimeout(resolve, 5))
const PROXY = { port: 4100, credentials: { username: 'sirus', password: 'secret' } }

async function rig(classify?: Parameters<typeof guardTarget>[0]['classify']) {
  const fake = createFakeBrowser()
  const client = createCdpClient(fake.transport)
  const guard = createRequestGuard({
    vetHost: (host) => Promise.resolve(host === 'intranet.test' ? 'is private' : undefined),
    now: () => 0,
  })
  const stop = await guardTarget({
    client,
    sessionId: 'w1',
    guard,
    proxy: PROXY,
    ...(classify === undefined ? {} : { classify }),
  })
  return { fake, guard, stop }
}

const answered = (fake: ReturnType<typeof createFakeBrowser>) =>
  fake.sent
    .filter((c) => c.method.startsWith('Fetch.') && c.method !== 'Fetch.enable')
    .map((c) => [c.method, c.params.requestId, c.sessionId])

describe('guardTarget', () => {
  it('intercepts every request of the target and asks to answer auth itself', async () => {
    const { fake } = await rig()
    expect(fake.sent[0]).toMatchObject({
      method: 'Fetch.enable',
      sessionId: 'w1',
      params: { patterns: [{ urlPattern: '*' }], handleAuthRequests: true },
    })
  })

  it('refuses a POST from a worker or iframe, even one the user approved for the page', async () => {
    const { fake, guard } = await rig()
    guard.approve({ method: 'POST', host: 'shop.test' })
    fake.emit(
      'Fetch.requestPaused',
      {
        requestId: 'a',
        request: { url: 'https://shop.test/buy', method: 'POST' },
        resourceType: 'Fetch',
      },
      'w1',
    )
    fake.emit(
      'Fetch.requestPaused',
      { requestId: 'b', request: { url: 'https://shop.test/x.js', method: 'GET' } },
      'w1',
    )
    fake.emit(
      'Fetch.requestPaused',
      { requestId: 'c', request: { url: 'http://intranet.test/', method: 'GET' } },
      'w1',
    )
    fake.emit('Fetch.requestPaused', { requestId: 'd', request: {} }, 'w1')
    fake.emit(
      'Fetch.requestPaused',
      { requestId: 'e', request: { url: 'https://x.test/', method: 'GET' } },
      'other',
    )
    await tick()
    expect(answered(fake)).toEqual([
      ['Fetch.failRequest', 'a', 'w1'],
      ['Fetch.continueRequest', 'b', 'w1'],
      ['Fetch.failRequest', 'c', 'w1'],
    ])
  })

  it('lets the page say which requests come from its top frame', async () => {
    const { fake, guard } = await rig((r) => ({ topFrame: r.frameId === 'main' }))
    guard.approve({ method: 'POST', host: 'shop.test' })
    fake.emit(
      'Fetch.requestPaused',
      {
        requestId: 'a',
        frameId: 'main',
        request: { url: 'https://shop.test/buy', method: 'POST' },
        resourceType: 'Document',
      },
      'w1',
    )
    await tick()
    expect(answered(fake)).toEqual([['Fetch.continueRequest', 'a', 'w1']])
  })

  it('gives the proxy its credentials, and refuses every other request for a password', async () => {
    const { fake, stop } = await rig()
    const challenge = (requestId: string, source: string, origin: string) => {
      fake.emit('Fetch.authRequired', { requestId, authChallenge: { source, origin } }, 'w1')
    }
    challenge('p', 'Proxy', 'http://127.0.0.1:4100')
    challenge('p2', 'Proxy', '127.0.0.1:4100')
    challenge('q', 'Proxy', 'http://127.0.0.1:9999')
    challenge('q2', 'Proxy', 'http://127.0.0.1:41000')
    challenge('s', 'Server', 'https://site.test')
    fake.emit('Fetch.authRequired', { requestId: 'bad' }, 'w1')
    fake.emit('Fetch.authRequired', { requestId: 'x', authChallenge: { origin: 'o' } }, 'zz')
    await tick()
    const replies = fake.sent
      .filter((c) => c.method === 'Fetch.continueWithAuth')
      .map((c) => [c.params.requestId, c.params.authChallengeResponse])
    expect(replies).toEqual([
      ['p', { response: 'ProvideCredentials', username: 'sirus', password: 'secret' }],
      ['p2', { response: 'ProvideCredentials', username: 'sirus', password: 'secret' }],
      ['q', { response: 'CancelAuth' }],
      ['q2', { response: 'CancelAuth' }],
      ['s', { response: 'CancelAuth' }],
    ])
    stop()
    challenge('later', 'Proxy', 'http://127.0.0.1:4100')
    await tick()
    expect(fake.sent.filter((c) => c.params.requestId === 'later')).toEqual([])
  })

  it('stops listening when interception cannot be turned on', async () => {
    const fake = createFakeBrowser()
    fake.handle('Fetch.enable', () => {
      throw new Error('Fetch.enable wasn’t found')
    })
    const client = createCdpClient(fake.transport)
    const guard = createRequestGuard({ vetHost: () => Promise.resolve(undefined), now: () => 0 })
    await expect(guardTarget({ client, sessionId: 'w1', guard, proxy: PROXY })).rejects.toThrow(
      /Fetch.enable/,
    )
  })
})
