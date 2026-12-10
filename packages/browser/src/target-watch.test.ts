import { describe, expect, it } from 'vitest'
import { createCdpClient } from './cdp-client.js'
import { createFakeBrowser, type FakeBrowser } from './fake-cdp.js'
import { createRequestGuard } from './request-guard.js'
import { watchTargets, type ContextEntry } from './target-watch.js'

const tick = () => new Promise((resolve) => setTimeout(resolve, 5))

function entry(): ContextEntry & { claimed: string[] } {
  const claimed: string[] = []
  return {
    claimed,
    guard: createRequestGuard({ vetHost: () => Promise.resolve(undefined), now: () => 0 }),
    proxy: { port: 4100, credentials: { username: 'u', password: 'p' } },
    claim(sessionId) {
      if (claimed.length > 0) return false
      claimed.push(sessionId)
      return true
    },
  }
}

const attach = (
  fake: FakeBrowser,
  sessionId: string,
  type: string,
  browserContextId: string | undefined,
  extra: Record<string, unknown> = {},
  from?: string,
) => {
  fake.emit(
    'Target.attachedToTarget',
    {
      sessionId,
      targetInfo: { targetId: `target-${sessionId}`, type, browserContextId, ...extra },
      waitingForDebugger: true,
    },
    from,
  )
}

const sentFor = (fake: FakeBrowser, sessionId: string) =>
  fake.sent.filter((c) => c.sessionId === sessionId).map((c) => c.method)
const closed = (fake: FakeBrowser) =>
  fake.sent.filter((c) => c.method === 'Target.closeTarget').map((c) => c.params.targetId)

async function rig() {
  const fake = createFakeBrowser()
  const client = createCdpClient(fake.transport)
  const watch = watchTargets(client)
  const ctx = entry()
  watch.register('ctx-1', ctx)
  await watch.start()
  return { fake, watch, ctx }
}

describe('watchTargets', () => {
  it('turns on auto-attach for the whole browser, pausing every new target', async () => {
    const { fake } = await rig()
    expect(fake.sent.find((c) => c.method === 'Target.setAutoAttach')).toMatchObject({
      params: { autoAttach: true, waitForDebuggerOnStart: true, flatten: true },
    })
  })

  it('gives the first page of a context to its owner and closes any other page', async () => {
    const { fake, ctx } = await rig()
    attach(fake, 'own', 'page', 'ctx-1')
    attach(fake, 'popup', 'page', 'ctx-1', { openerId: 'target-own' })
    attach(fake, 'noopener', 'page', 'ctx-1')
    attach(fake, 'stray', 'page', undefined)
    attach(fake, 'elsewhere', 'page', 'ctx-unknown')
    await tick()
    expect(ctx.claimed).toEqual(['own'])
    expect(closed(fake)).toEqual([
      'target-popup',
      'target-noopener',
      'target-stray',
      'target-elsewhere',
    ])
    expect(sentFor(fake, 'popup')).not.toContain('Runtime.runIfWaitingForDebugger')
  })

  it('leaves alone the blank page the browser starts with', async () => {
    const fake = createFakeBrowser()
    const client = createCdpClient(fake.transport)
    fake.handle('Target.setAutoAttach', () => {
      fake.emit('Target.attachedToTarget', {
        sessionId: 'launch',
        targetInfo: { targetId: 'first', type: 'page', browserContextId: 'default' },
        waitingForDebugger: false,
      })
      return {}
    })
    await watchTargets(client).start()
    await tick()
    expect(closed(fake)).toEqual([])
  })

  it('guards an iframe before it runs: interception, no service workers, its own children', async () => {
    const { fake } = await rig()
    attach(fake, 'frame', 'iframe', 'ctx-1', {}, 'own')
    await tick()
    expect(sentFor(fake, 'frame')).toEqual([
      'Fetch.enable',
      'Network.setBypassServiceWorker',
      'Target.setAutoAttach',
      'Runtime.runIfWaitingForDebugger',
    ])
  })

  it('guards service workers and workers the same way before they run', async () => {
    const { fake } = await rig()
    attach(fake, 'sw', 'service_worker', 'ctx-1')
    attach(fake, 'w', 'worker', 'ctx-1', {}, 'own')
    await tick()
    for (const session of ['sw', 'w']) {
      expect(sentFor(fake, session)).toEqual([
        'Fetch.enable',
        'Target.setAutoAttach',
        'Runtime.runIfWaitingForDebugger',
      ])
    }
  })

  it('never resumes a target it could not guard, or one outside SIRUS contexts', async () => {
    const { fake } = await rig()
    fake.handle('Fetch.enable', (_params, sessionId) => {
      if (sessionId === 'stubborn') throw new Error('not supported')
      return {}
    })
    attach(fake, 'stubborn', 'worker', 'ctx-1')
    attach(fake, 'foreign-sw', 'service_worker', undefined)
    await tick()
    expect(sentFor(fake, 'stubborn')).toEqual(['Fetch.enable'])
    expect(sentFor(fake, 'foreign-sw')).toEqual([])
    expect(closed(fake)).toEqual(['target-foreign-sw'])
  })

  it('stops guarding a target once it detaches, and a context once it is gone', async () => {
    const { fake, watch } = await rig()
    attach(fake, 'frame', 'iframe', 'ctx-1')
    await tick()
    fake.emit('Target.detachedFromTarget', { sessionId: 'frame' })
    fake.emit('Target.detachedFromTarget', { nonsense: true })
    fake.emit('Fetch.authRequired', { requestId: 'r', authChallenge: { origin: 'x' } }, 'frame')
    watch.unregister('ctx-1')
    attach(fake, 'late', 'iframe', 'ctx-1')
    fake.emit('Target.attachedToTarget', { bad: true })
    await tick()
    expect(fake.sent.filter((c) => c.method === 'Fetch.continueWithAuth')).toEqual([])
    expect(sentFor(fake, 'late')).toEqual([])
    watch.stop()
    attach(fake, 'after-stop', 'page', 'ctx-1')
    await tick()
    expect(closed(fake)).toEqual(['target-late'])
  })
})
