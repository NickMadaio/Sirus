import { describe, expect, it } from 'vitest'
import type { TurnEvent } from '@sirus/contracts'
import { createFakeHelper } from './testing/fake-helper.js'
import { call, collect, createTestCore, finalOf, say, waitFor } from './testing/harness.js'

const MAC = { platform: 'darwin', homeDir: '/Users/tester' } as const

async function setup(options: {
  readonly script: Parameters<typeof createTestCore>[0]['script']
  readonly enabled: boolean
}) {
  const helper = createFakeHelper()
  const t = await createTestCore({
    script: options.script,
    config: { computer: { enabled: options.enabled } },
    deps: {
      os: MAC,
      computerHelper: {
        exists: () => true,
        trust: () => Promise.resolve({ ok: true }),
        connect: () => helper,
        sleep: () => Promise.resolve(),
      },
    },
  })
  const session = await t.core.sessions.create()
  return { t, session, helper }
}

const toolNames = (t: Awaited<ReturnType<typeof setup>>['t']): readonly string[] =>
  t.provider.requests().flatMap((request) => request.tools?.map((tool) => tool.name) ?? [])

const results = (events: readonly TurnEvent[]) =>
  events.flatMap((e) => (e.type === 'tool.result' ? [e] : []))

describe('use_computer, the hand-off from chat', () => {
  it('runs the request under the computer tools, asking the user the same way', async () => {
    const { t, session } = await setup({
      enabled: true,
      script: [
        call('u1', 'use_computer', { request: "set Claude's effort to max" }),
        call('c1', 'computer_snapshot', {}),
        say('Effort is now max.'),
        say('Done: the effort level is max.'),
      ],
    })
    const turn = await t.core.startTurn(session.id, { text: 'make it think harder', skill: 'chat' })
    await waitFor(() => t.core.pendingAsk(turn.turnId) !== undefined)
    const card = t.core.pendingAsk(turn.turnId) as { request: { id: string; title: string } }
    expect(card.request.title).toBe("Allow SIRUS to use 'Mail'?")
    await t.core.answer(turn.turnId, {
      kind: 'approval',
      askId: card.request.id,
      decision: 'partial',
      itemIds: ['read'],
      scope: 'once',
    })
    const events = await collect(turn.events)
    expect(finalOf(events).summary).toBe('Done: the effort level is max.')
    const [handOff] = results(events)
    expect(handOff).toMatchObject({ status: 'ok' })
    const last = t.provider.requests().at(-1)
    expect(JSON.stringify(last?.messages)).toContain('Effort is now max.')
  })

  it('is offered to chat and research when computer use is on', async () => {
    const { t, session } = await setup({ enabled: true, script: [say('hi'), say('hi')] })
    await collect((await t.core.startTurn(session.id, { text: 'hello', skill: 'chat' })).events)
    await collect((await t.core.startTurn(session.id, { text: 'hello', skill: 'research' })).events)
    expect(toolNames(t).filter((name) => name === 'use_computer')).toHaveLength(2)
  })

  it('is not offered when computer use is off, nor inside the computer skill', async () => {
    const off = await setup({ enabled: false, script: [say('hi')] })
    await collect(
      (await off.t.core.startTurn(off.session.id, { text: 'hello', skill: 'chat' })).events,
    )
    expect(toolNames(off.t)).not.toContain('use_computer')
    const on = await setup({ enabled: true, script: [say('hi')] })
    await collect(
      (await on.t.core.startTurn(on.session.id, { text: 'hello', skill: 'computer' })).events,
    )
    expect(toolNames(on.t)).not.toContain('use_computer')
  })

  it('tells a chat turn how to hand off, or what to say when computer use is off', async () => {
    const on = await setup({ enabled: true, script: [say('hi')] })
    await collect(
      (await on.t.core.startTurn(on.session.id, { text: 'hello', skill: 'chat' })).events,
    )
    expect(JSON.stringify(on.t.provider.requests()[0]?.messages)).toContain('use_computer')
    const off = await setup({ enabled: false, script: [say('hi')] })
    await collect(
      (await off.t.core.startTurn(off.session.id, { text: 'hello', skill: 'chat' })).events,
    )
    expect(JSON.stringify(off.t.provider.requests()[0]?.messages)).toContain(
      'Let SIRUS use apps on this Mac',
    )
  })

  it('is blocked in plan mode, and nothing reaches the helper', async () => {
    const { t, session, helper } = await setup({
      enabled: true,
      script: [call('u1', 'use_computer', { request: 'open Mail' }), say('I cannot do that.')],
    })
    await t.core.sessions.update(session.id, { mode: 'plan' })
    const turn = await t.core.startTurn(session.id, { text: 'open Mail', skill: 'chat' })
    const events = await collect(turn.events)
    expect(events.some((e) => e.type === 'approval.request')).toBe(false)
    expect(results(events)[0]).toMatchObject({ status: 'denied' })
    expect(helper.methods()).toEqual([])
  })

  it('asks before it runs in ask mode', async () => {
    const { t, session, helper } = await setup({
      enabled: true,
      script: [call('u1', 'use_computer', { request: 'open Mail' }), say('Not done.')],
    })
    await t.core.sessions.update(session.id, { mode: 'ask' })
    const turn = await t.core.startTurn(session.id, { text: 'open Mail', skill: 'chat' })
    await waitFor(() => t.core.pendingAsk(turn.turnId) !== undefined)
    const card = t.core.pendingAsk(turn.turnId) as { request: { id: string } }
    await t.core.answer(turn.turnId, {
      kind: 'approval',
      askId: card.request.id,
      decision: 'deny_all',
    })
    const events = await collect(turn.events)
    expect(results(events)[0]).toMatchObject({ status: 'denied' })
    expect(helper.methods()).toEqual([])
  })

  it('runs in auto mode with only the app card, none for the hand-off itself', async () => {
    const { t, session } = await setup({
      enabled: true,
      script: [
        call('u1', 'use_computer', { request: 'open Mail' }),
        call('c1', 'computer_snapshot', {}),
        say('Opened.'),
        say('Done.'),
      ],
    })
    await t.core.sessions.update(session.id, { mode: 'auto' })
    const turn = await t.core.startTurn(session.id, { text: 'open Mail', skill: 'chat' })
    await waitFor(() => t.core.pendingAsk(turn.turnId) !== undefined)
    const card = t.core.pendingAsk(turn.turnId) as { request: { id: string; title: string } }
    expect(card.request.title).toBe("Allow SIRUS to use 'Mail'?")
    await t.core.answer(turn.turnId, {
      kind: 'approval',
      askId: card.request.id,
      decision: 'partial',
      itemIds: ['read'],
      scope: 'once',
    })
    const events = await collect(turn.events)
    expect(results(events)[0]).toMatchObject({ status: 'ok' })
  })
})
