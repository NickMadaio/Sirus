import { SirusError } from '@sirus/contracts'
import { describe, expect, it } from 'vitest'
import { createLazyHelper } from './lazy-helper.js'
import { createFakeHelper, type FakeHelper } from './testing/fake-helper.js'

function setup(path: string | null = '/helper') {
  const made: FakeHelper[] = []
  const state = { bornDead: false }
  const lazy = createLazyHelper({
    locate: () =>
      path === null
        ? Promise.reject(new SirusError('unsupported', 'helpers/mac/scripts/bundle.sh'))
        : Promise.resolve(path),
    connect: () => {
      const helper = createFakeHelper()
      if (state.bornDead) helper.crash()
      made.push(helper)
      return helper
    },
  })
  return { lazy, made, state }
}

describe('the lazy helper', () => {
  it('starts nothing until the first call, and only one helper for many calls', async () => {
    const { lazy, made } = setup()
    expect(made).toHaveLength(0)
    expect(lazy.running).toBe(false)
    await lazy.call('frontmost', {})
    await lazy.call('frontmost', {})
    expect(made).toHaveLength(1)
    expect(lazy.running).toBe(true)
  })

  it('says how to install the helper when it is not found, and starts nothing', async () => {
    const { lazy, made } = setup(null)
    const error = await lazy.call('frontmost', {}).catch((e: unknown) => e)
    expect(error).toMatchObject({ code: 'unsupported' })
    expect((error as Error).message).toContain('helpers/mac/scripts/bundle.sh')
    expect(made).toHaveLength(0)
  })

  it('starts a new helper once after a crash, and not for the crashed call', async () => {
    const { lazy, made } = setup()
    await lazy.call('frontmost', {})
    made[0]?.crash()
    expect(lazy.running).toBe(false)
    await lazy.call('frontmost', {})
    expect(made).toHaveLength(2)
  })

  it('gives up when the new helper is dead on arrival too', async () => {
    const { lazy, made, state } = setup()
    await lazy.call('frontmost', {})
    made[0]?.crash()
    state.bornDead = true
    await expect(lazy.call('frontmost', {})).rejects.toThrow('closed')
    await expect(lazy.call('frontmost', {})).rejects.toThrow('keeps stopping')
    expect(made).toHaveLength(2)
  })

  it('earns the respawn back after a successful call', async () => {
    const { lazy, made } = setup()
    await lazy.call('frontmost', {})
    made[0]?.crash()
    await lazy.call('frontmost', {})
    await lazy.call('frontmost', {})
    made[1]?.crash()
    await lazy.call('frontmost', {})
    expect(made).toHaveLength(3)
  })

  it('closes the running helper, and refuses calls afterwards', async () => {
    const { lazy, made } = setup()
    await lazy.call('frontmost', {})
    lazy.close()
    expect(made[0]?.closeCalls()).toBe(1)
    expect(lazy.closed).toBe(true)
    await expect(lazy.call('frontmost', {})).rejects.toThrow('shut down')
    expect(made).toHaveLength(1)
  })

  it('close before any call spawns nothing', () => {
    const { lazy, made } = setup()
    lazy.close()
    expect(made).toHaveLength(0)
  })
})

describe('the lazy helper: vetting and concurrency', () => {
  it('surfaces the reason when the helper may not be started, and spawns nothing', async () => {
    const made: unknown[] = []
    const lazy = createLazyHelper({
      locate: () =>
        Promise.reject(new SirusError('policy_denied', 'its code signature does not verify')),
      connect: () => {
        made.push(1)
        return createFakeHelper()
      },
    })
    await expect(lazy.call('frontmost', {})).rejects.toThrow('code signature')
    expect(made).toHaveLength(0)
  })

  it('two first calls at once start one helper', async () => {
    const { lazy, made } = setup()
    await Promise.all([lazy.call('frontmost', {}), lazy.call('frontmost', {})])
    expect(made).toHaveLength(1)
  })

  it('does not start a helper that finished locating after close', async () => {
    const made: unknown[] = []
    let release: (path: string) => void = () => undefined
    const lazy = createLazyHelper({
      locate: () =>
        new Promise<string>((resolve) => {
          release = resolve
        }),
      connect: () => {
        made.push(1)
        return createFakeHelper()
      },
    })
    const pending = lazy.call('frontmost', {})
    lazy.close()
    release('/helper')
    await expect(pending).rejects.toThrow('shut down')
    expect(made).toHaveLength(0)
  })

  it('restart closes the running helper and the next call starts a fresh one', async () => {
    const { lazy, made } = setup()
    await lazy.call('frontmost', {})
    await lazy.restart()
    expect(made[0]?.closeCalls()).toBe(1)
    expect(lazy.running).toBe(false)
    await lazy.call('frontmost', {})
    expect(made).toHaveLength(2)
    expect(lazy.closed).toBe(false)
  })

  it('restart waits for a start in flight, then closes that helper', async () => {
    const made: FakeHelper[] = []
    let release: (path: string) => void = () => undefined
    const lazy = createLazyHelper({
      locate: () =>
        new Promise<string>((resolve) => {
          release = resolve
        }),
      connect: () => {
        const helper = createFakeHelper()
        made.push(helper)
        return helper
      },
    })
    const first = lazy.call('frontmost', {}).catch(() => undefined)
    const restarted = lazy.restart()
    release('/helper')
    await restarted
    await first
    expect(made).toHaveLength(1)
    expect(made[0]?.closeCalls()).toBe(1)
    expect(lazy.running).toBe(false)
  })

  it('restart after close does nothing', async () => {
    const { lazy, made } = setup()
    await lazy.call('frontmost', {})
    lazy.close()
    await lazy.restart()
    expect(made[0]?.closeCalls()).toBe(1)
  })
})
