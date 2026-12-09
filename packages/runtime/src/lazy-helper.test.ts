import { describe, expect, it } from 'vitest'
import { createLazyHelper } from './lazy-helper.js'
import { createFakeHelper, type FakeHelper } from './testing/fake-helper.js'

function setup(path: string | null = '/helper') {
  const made: FakeHelper[] = []
  const state = { bornDead: false }
  const lazy = createLazyHelper({
    locate: () => path ?? undefined,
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
