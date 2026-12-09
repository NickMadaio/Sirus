import { describe, expect, it } from 'vitest'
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

  it('lets a running turn finish on its own core, then closes that core', async () => {
    const first = createFakeCore()
    const second = createFakeCore()
    const core = createCoreSwitch(first)
    const heard: CoreEvent[] = []
    core.subscribe((event) => heard.push(event))
    const session = await core.sessions.create({})
    const { turnId } = await core.startTurn(session.id, { text: 'go' })
    core.replace(second)
    expect(first.closed()).toBe(false)
    core.steer(turnId, 'still reaches the first core')
    expect(first.calls().at(-1)?.method).toBe('steer')
    core.cancel(turnId)
    await until(() => first.closed())
    expect(second.closed()).toBe(false)
    second.emit({ type: 'session', session: (await first.sessions.get(session.id)).session })
    expect(heard.length).toBeGreaterThan(0)
    await core.close()
    expect(second.closed()).toBe(true)
  })
})
