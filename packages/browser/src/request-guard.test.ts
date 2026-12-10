import { describe, expect, it, vi } from 'vitest'
import { createRequestGuard, type PausedRequest } from './request-guard.js'

const doc = { resourceType: 'Document', topFrame: true } as const

function make(reasons: Record<string, string> = {}, clock = { t: 0 }) {
  const vetHost = vi.fn((host: string) => Promise.resolve(reasons[host]))
  const guard = createRequestGuard({ vetHost, now: () => clock.t })
  return { guard, vetHost, clock }
}

const req = (over: Partial<PausedRequest>): PausedRequest => ({
  url: 'https://shop.test/',
  method: 'GET',
  resourceType: 'Document',
  topFrame: true,
  ...over,
})

describe('createRequestGuard: addresses', () => {
  it('lets public pages and passive schemes through', async () => {
    const { guard } = make()
    for (const url of [
      'https://example.com/a',
      'data:text/plain,hi',
      'blob:https://x/1',
      'about:blank',
    ]) {
      expect(await guard.decide(req({ url, resourceType: 'Image' }))).toEqual({
        action: 'continue',
      })
    }
  })

  it('refuses other schemes and addresses it cannot read', async () => {
    const { guard } = make()
    expect(await guard.decide(req({ url: 'file:///etc/passwd' }))).toMatchObject({
      action: 'fail',
      reason: expect.stringContaining('file:') as string,
    })
    expect(await guard.decide(req({ url: 'nonsense' }))).toMatchObject({ action: 'fail' })
  })

  it('refuses hosts the vetting refuses, including subresources, and remembers briefly', async () => {
    const { guard, vetHost, clock } = make({ 'intranet.test': 'is a private-network address' })
    const verdict = await guard.decide(req({ url: 'http://intranet.test/x', resourceType: 'XHR' }))
    expect(verdict).toEqual({
      action: 'fail',
      reason: 'intranet.test was not opened: is a private-network address.',
    })
    await guard.decide(req({ url: 'http://intranet.test/y', resourceType: 'XHR' }))
    expect(vetHost).toHaveBeenCalledTimes(1)
    clock.t = 60_000
    await guard.decide(req({ url: 'http://intranet.test/z', resourceType: 'XHR' }))
    expect(vetHost).toHaveBeenCalledTimes(2)
    expect(guard.takeBlocks()).toHaveLength(1)
    expect(guard.takeBlocks()).toEqual([])
  })

  it('allows a private host the user typed, and only that one', async () => {
    const { guard } = make({ '192.168.1.5': 'private', '10.0.0.1': 'private' })
    guard.allowHosts(['192.168.1.5'])
    expect(await guard.decide(req({ url: 'http://192.168.1.5/', ...doc }))).toEqual({
      action: 'continue',
    })
    expect(await guard.decide(req({ url: 'http://10.0.0.1/' }))).toMatchObject({ action: 'fail' })
    guard.allowHosts([])
    expect(await guard.decide(req({ url: 'http://192.168.1.5/' }))).toMatchObject({
      action: 'fail',
    })
  })
})

describe('createRequestGuard: sending', () => {
  it.each(['Document', 'Fetch', 'XHR', 'Ping', 'EventSource', 'Other', undefined])(
    'refuses an unapproved POST of type %s',
    async (resourceType) => {
      const { guard } = make()
      const verdict = await guard.decide(
        req({ url: 'https://shop.test/buy', method: 'POST', resourceType }),
      )
      expect(verdict).toMatchObject({
        action: 'fail',
        reason: expect.stringContaining('tried to send data (POST to shop.test)') as string,
      })
      expect(guard.takeBlockedSends()).toEqual([
        { method: 'POST', host: 'shop.test', resourceType },
      ])
    },
  )

  it('refuses PUT, PATCH and DELETE too, but never GET, HEAD or OPTIONS', async () => {
    const { guard } = make()
    for (const method of ['PUT', 'patch', 'DELETE']) {
      expect((await guard.decide(req({ method, resourceType: 'Fetch' }))).action).toBe('fail')
    }
    for (const method of ['GET', 'HEAD', 'options']) {
      expect((await guard.decide(req({ method, resourceType: 'Fetch' }))).action).toBe('continue')
    }
  })

  it('lets exactly the approved method and host through once, from the top frame', async () => {
    const { guard } = make()
    guard.approve({ method: 'POST', host: 'shop.test' })
    const post = req({ url: 'https://shop.test/buy', method: 'POST' })
    expect(await guard.decide({ ...post, topFrame: false })).toMatchObject({ action: 'fail' })
    expect(await guard.decide({ ...post, url: 'https://evil.test/x' })).toMatchObject({
      action: 'fail',
    })
    expect(await guard.decide({ ...post, method: 'PUT' })).toMatchObject({ action: 'fail' })
    expect(await guard.decide(post)).toEqual({ action: 'continue' })
    expect(await guard.decide(post)).toMatchObject({ action: 'fail' })
  })

  it('ends an approval when the action is over', async () => {
    const { guard } = make()
    guard.approve({ method: 'POST', host: 'shop.test' })
    guard.approve(undefined)
    expect(await guard.decide(req({ url: 'https://shop.test/buy', method: 'POST' }))).toMatchObject(
      { action: 'fail' },
    )
  })

  it('counts a GET form submission to another path as sending, but not one to the same path', async () => {
    const { guard } = make()
    const form = req({
      url: 'https://shop.test/search?q=x',
      formSubmission: true,
      fromUrl: 'https://shop.test/list',
    })
    expect(await guard.decide(form)).toMatchObject({
      action: 'fail',
      reason: expect.stringContaining('A form on the page tried to send') as string,
    })
    expect(await guard.decide({ ...form, url: 'https://shop.test/list?sort=price#x' })).toEqual({
      action: 'continue',
    })
    guard.approve({ method: 'GET', host: 'shop.test' })
    expect(await guard.decide(form)).toEqual({ action: 'continue' })
    expect(await guard.decide({ ...form, formSubmission: false })).toEqual({ action: 'continue' })
  })

  it('remembers the last refused send for an approval card, until a new page', async () => {
    const { guard } = make()
    expect(guard.lastBlockedSend()).toBeUndefined()
    await guard.decide(
      req({ url: 'https://api.shop.test/cart', method: 'POST', resourceType: 'XHR' }),
    )
    guard.takeBlockedSends()
    expect(guard.lastBlockedSend()).toEqual({
      method: 'POST',
      host: 'api.shop.test',
      resourceType: 'XHR',
    })
    guard.forgetBlockedSend()
    expect(guard.lastBlockedSend()).toBeUndefined()
  })
})
