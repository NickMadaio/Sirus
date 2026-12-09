import { describe, expect, it, vi } from 'vitest'
import type { CoreEvent } from '@sirus/runtime'
import { createCoreSwitch } from './core-switch.js'
import { createFakeCore } from './testing/fake-core.js'
import { until } from './testing/harness.js'

describe('createCoreSwitch', () => {
  it('delegates to the current core and forwards its events', async () => {
    const first = createFakeCore()
    const core = createCoreSwitch(first)
    const heard: CoreEvent[] = []
    const stop = core.subscribe((event) => heard.push(event))
    const session = await core.sessions.create({})
    const { turnId } = await core.startTurn(session.id, { text: 'hi' })
    await until(() => heard.some((event) => event.type === 'turn'))
    expect((await core.health()).ok).toBe(true)
    expect((await core.models()).models).toEqual([])
    expect(core.pendingAsk(turnId)).toBeUndefined()
    await core.answer(turnId, { kind: 'question', askId: 'q' })
    core.steer(turnId, 'x')
    core.cancel(turnId)
    await expect(core.undo()).rejects.toThrow()
    stop()
    await core.close()
    expect(first.closed()).toBe(true)
  })

  it('unloads through the current core, but not while a turn runs', async () => {
    const first = createFakeCore()
    const core = createCoreSwitch(first)
    await core.unloadModel('m')
    expect(first.calls().map((call) => call.method)).toEqual(['unloadModel'])
    const session = await core.sessions.create({})
    const { turnId } = await core.startTurn(session.id, { text: 'go' })
    await expect(core.unloadModel('m')).rejects.toMatchObject({ details: { conflict: true } })
    expect(first.calls().filter((call) => call.method === 'unloadModel')).toHaveLength(1)
    first.finish(turnId)
    await until(() => !core.busy())
    await core.unloadModel('m')
    expect(first.calls().filter((call) => call.method === 'unloadModel')).toHaveLength(2)
  })

  it('closes an idle core at once and routes new work to the replacement', async () => {
    const first = createFakeCore()
    const second = createFakeCore()
    const core = createCoreSwitch(first)
    core.replace(second)
    await until(() => first.closed())
    await core.sessions.create({})
    expect(await second.sessions.list()).toHaveLength(1)
    expect(await first.sessions.list()).toHaveLength(0)
  })

  it('refuses a settings change while a turn runs, and lets turns start again after', async () => {
    const first = createFakeCore()
    const core = createCoreSwitch(first)
    const session = await core.sessions.create({})
    const { turnId } = await core.startTurn(session.id, { text: 'go' })
    const work = vi.fn(() => Promise.resolve('saved'))
    await expect(core.whileIdle(work)).rejects.toMatchObject({
      code: 'validation',
      details: { conflict: true },
      message: expect.stringMatching(/while a reply is running/) as unknown,
    })
    expect(work).not.toHaveBeenCalled()
    expect(() => {
      core.replace(createFakeCore())
    }).toThrow(/running/)
    core.cancel(turnId)
    await until(() => !core.busy())
    expect(await core.whileIdle(work)).toBe('saved')
    expect(work).toHaveBeenCalledOnce()
  })

  it('holds new turns off while a settings change is in flight', async () => {
    const core = createCoreSwitch(createFakeCore())
    const session = await core.sessions.create({})
    let release: () => void = () => undefined
    const change = core.whileIdle(
      () =>
        new Promise<void>((resolve) => {
          release = resolve
        }),
    )
    await expect(core.startTurn(session.id, { text: 'now' })).rejects.toMatchObject({
      details: { conflict: true },
    })
    release()
    await change
    const { turnId } = await core.startTurn(session.id, { text: 'later' })
    core.cancel(turnId)
  })

  it('counts a turn as running from the moment it starts, so no change slips in', async () => {
    const core = createCoreSwitch(createFakeCore())
    const session = await core.sessions.create({})
    const starting = core.startTurn(session.id, { text: 'go' })
    expect(core.busy()).toBe(true)
    const { turnId } = await starting
    core.cancel(turnId)
  })

  it('does not count a turn that failed to start', async () => {
    const core = createCoreSwitch(createFakeCore())
    await expect(core.startTurn('missing', { text: 'x' })).rejects.toThrow()
    expect(core.busy()).toBe(false)
  })
})
