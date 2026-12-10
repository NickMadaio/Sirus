import { describe, expect, it } from 'vitest'
import type { TurnEvent } from '@sirus/contracts'
import { HelperError } from '@sirus/computer'
import { createFakeHelper, type FakeHelperOptions } from './testing/fake-helper.js'
import { modelInfo } from './testing/models.js'
import { call, collect, createTestCore, finalOf, say, waitFor } from './testing/harness.js'

const MAC = { platform: 'darwin', homeDir: '/Users/tester' } as const

/** A model big enough for computer use; the default test model is 4B, which is not. */
const STRONG = modelInfo('m:4b', { parameterSize: '9B', sizeBytes: 6_000_000_000 })

async function setup(options: {
  readonly script: Parameters<typeof createTestCore>[0]['script']
  readonly enabled: boolean
  readonly helper?: FakeHelperOptions
  readonly models?: Parameters<typeof createTestCore>[0]['models']
}) {
  const helper = createFakeHelper(options.helper)
  const t = await createTestCore({
    script: options.script,
    models: options.models ?? [STRONG],
    config: { computer: { enabled: options.enabled } },
    deps: {
      os: MAC,
      computerHelper: {
        exists: () => true,
        trust: () => Promise.resolve({ ok: true }),
        // A permission check closes the client it was given: let the shared fake stay open.
        connect: () => ({ ...helper, close: () => undefined }),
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
    // It only looked, and a change was asked for: that is not a success, and its claim is dropped.
    expect(handOff).toMatchObject({ status: 'error' })
    const last = t.provider.requests().at(-1)
    expect(JSON.stringify(last?.messages)).toContain('Nothing was changed')
    expect(JSON.stringify(last?.messages)).not.toContain('Effort is now max.')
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

  it("runs in don't-ask mode with no card at all, reading or acting", async () => {
    const { t, session } = await setup({
      enabled: true,
      script: [
        call('u1', 'use_computer', { request: 'open Mail' }),
        call('c1', 'computer_open_app', { app: 'Mail' }),
        call('c2', 'computer_snapshot', {}),
        call('c3', 'computer_click', { n: 1 }),
        say('Opened.'),
        say('Done.'),
      ],
      helper: { answers: { act: { ok: true } } },
    })
    await t.core.sessions.update(session.id, { mode: 'auto' })
    const turn = await t.core.startTurn(session.id, { text: 'open Mail', skill: 'chat' })
    const events = await collect(turn.events)
    expect(events.some((e) => e.type === 'approval.request')).toBe(false)
    expect(results(events)[0]).toMatchObject({ status: 'ok' })
    expect(
      t.provider
        .requests()
        .at(-1)
        ?.messages.map((m) => m.content)
        .join('\n'),
    ).toContain('computer_click: ok')
  })

  it('in the default mode asks once for the app, and never to open it', async () => {
    const { t, session } = await setup({
      enabled: true,
      script: [
        call('u1', 'use_computer', { request: 'open Mail' }),
        call('c1', 'computer_open_app', { app: 'Mail' }),
        call('c2', 'computer_snapshot', {}),
        call('c3', 'computer_snapshot', {}),
        say('Looked.'),
        say('Done.'),
      ],
    })
    const turn = await t.core.startTurn(session.id, { text: 'open Mail', skill: 'chat' })
    await allowReading(t, turn.turnId)
    const events = await collect(turn.events)
    const cards = events.flatMap((e) => (e.type === 'approval.request' ? [e.request.title] : []))
    expect(cards).toEqual(["Allow SIRUS to use 'Mail'?"])
  })
})

const CLAIM = 'I changed the permission mode of my Claude session to plan.'

async function allowReading(
  t: Awaited<ReturnType<typeof setup>>['t'],
  turnId: string,
  scope: 'once' | 'always' = 'always',
) {
  await waitFor(() => t.core.pendingAsk(turnId) !== undefined)
  const card = t.core.pendingAsk(turnId) as { request: { id: string } }
  await t.core.answer(turnId, {
    kind: 'approval',
    askId: card.request.id,
    decision: 'partial',
    itemIds: ['read'],
    scope,
  })
}

describe('use_computer never reports an action that did not happen', () => {
  it('says nothing was changed when every tool call failed, whatever the sub-agent claims', async () => {
    const untrusted = new HelperError('remote', 'snapshot', 'not trusted', 'ax_not_trusted')
    const { t, session } = await setup({
      enabled: true,
      helper: { failures: { snapshot: untrusted } },
      script: [
        call('u1', 'use_computer', {
          request: 'change the permission mode of my claude session to plan',
        }),
        call('c1', 'computer_snapshot', {}),
        call('c2', 'computer_open_app', { app: 'SIRUS' }),
        say(CLAIM),
        say('Done. The permission mode is now plan.'),
      ],
    })
    const turn = await t.core.startTurn(session.id, { text: 'make it plan', skill: 'chat' })
    await allowReading(t, turn.turnId)
    const events = await collect(turn.events)
    const [handOff] = results(events)
    expect(handOff).toMatchObject({ status: 'error' })
    expect(handOff?.summary).toMatch(/^Nothing was changed/)
    const lastRequest = JSON.stringify(t.provider.requests().at(-1)?.messages)
    expect(lastRequest).toContain('Nothing was changed')
    expect(lastRequest).toContain('SIRUS Helper')
    expect(lastRequest).toContain('computer_open_app: error')
    expect(lastRequest).not.toContain('permission mode of my Claude session')
  })

  it('keeps the sub-agent report when an acting call worked', async () => {
    const { t, session } = await setup({
      enabled: true,
      helper: { answers: { act: { ok: true } } },
      script: [
        call('u1', 'use_computer', { request: 'click Send in Mail' }),
        call('c1', 'computer_snapshot', {}),
        call('c2', 'computer_click', { n: 1 }),
        say('Clicked Send.'),
        say('Done.'),
      ],
    })
    const turn = await t.core.startTurn(session.id, { text: 'send it', skill: 'chat' })
    await waitFor(() => t.core.pendingAsk(turn.turnId) !== undefined)
    const card = t.core.pendingAsk(turn.turnId) as { request: { id: string } }
    await t.core.answer(turn.turnId, {
      kind: 'approval',
      askId: card.request.id,
      decision: 'partial',
      itemIds: ['read', 'act'],
      scope: 'always',
    })
    const events = await collect(turn.events)
    const lastRequest = JSON.stringify(t.provider.requests().at(-1)?.messages)
    expect(lastRequest).toContain('computer_click: ok')
    expect(lastRequest).toContain('Clicked Send.')
    expect(results(events)[0]).toMatchObject({ status: 'ok' })
  })

  it('tells the parent never to claim an action the log does not show', async () => {
    const { t, session } = await setup({ enabled: true, script: [say('hi')] })
    await collect((await t.core.startTurn(session.id, { text: 'hello', skill: 'chat' })).events)
    expect(JSON.stringify(t.provider.requests()[0]?.messages)).toContain(
      'unless the use_computer log shows',
    )
  })
})

describe('use_computer and the macOS permissions', () => {
  it('stops before delegating when Accessibility is missing, and points at the Permissions page', async () => {
    const { t, session, helper } = await setup({
      enabled: true,
      helper: { answers: { permissions: { accessibility: false, screenRecording: true } } },
      script: [call('u1', 'use_computer', { request: 'open Mail' }), say('I could not.')],
    })
    await t.core.sessions.update(session.id, { mode: 'auto' })
    const turn = await t.core.startTurn(session.id, { text: 'open Mail', skill: 'chat' })
    const events = await collect(turn.events)
    expect(results(events)[0]).toMatchObject({ status: 'error' })
    expect(results(events)[0]?.summary).toContain('SIRUS Helper')
    const note = events.find(
      (e) => e.type === 'progress.note' && e.text.includes('Permissions & access'),
    )
    expect(note).toBeDefined()
    expect(helper.methods()).not.toContain('snapshot')
    expect(t.provider.requests()).toHaveLength(2)
  })

  it('goes ahead when the check cannot be made', async () => {
    const { t, session } = await setup({
      enabled: true,
      helper: { failures: { permissions: new Error('no answer') } },
      script: [
        call('u1', 'use_computer', { request: 'open Mail' }),
        call('c1', 'computer_snapshot', {}),
        say('Looked.'),
        say('Done.'),
      ],
    })
    const turn = await t.core.startTurn(session.id, { text: 'open Mail', skill: 'chat' })
    await allowReading(t, turn.turnId)
    await collect(turn.events)
    expect(t.provider.requests().length).toBeGreaterThan(2)
  })
})

describe('use_computer and the model it runs on', () => {
  it('will not run on a tiny model, and says so', async () => {
    const { t, session, helper } = await setup({
      enabled: true,
      models: [modelInfo('m:4b')],
      script: [call('u1', 'use_computer', { request: 'open Mail' }), say('I could not.')],
    })
    await t.core.sessions.update(session.id, { mode: 'auto' })
    const turn = await t.core.startTurn(session.id, { text: 'open Mail', skill: 'chat' })
    const events = await collect(turn.events)
    expect(results(events)[0]).toMatchObject({ status: 'error' })
    expect(results(events)[0]?.summary).toContain('7B')
    expect(helper.methods()).not.toContain('snapshot')
  })
})

describe('an approval belongs to one chat', () => {
  it("using an app in a don't-ask chat grants nothing to another chat", async () => {
    const { t } = await setup({
      enabled: true,
      script: [
        call('u1', 'use_computer', { request: 'look at Mail' }),
        call('c1', 'computer_snapshot', {}),
        say('Looked.'),
        say('Done.'),
        call('u2', 'use_computer', { request: 'look at Mail' }),
        call('c2', 'computer_snapshot', {}),
        say('Looked.'),
        say('Done.'),
      ],
    })
    const first = await t.core.sessions.create()
    await t.core.sessions.update(first.id, { mode: 'auto' })
    const turn1 = await t.core.startTurn(first.id, { text: 'look at Mail', skill: 'chat' })
    const events1 = await collect(turn1.events)
    expect(events1.some((e) => e.type === 'approval.request')).toBe(false)
    const second = await t.core.sessions.create()
    await t.core.sessions.update(second.id, { mode: 'ask' })
    const turn2 = await t.core.startTurn(second.id, { text: 'look at Mail', skill: 'chat' })
    // Ask-every-time also asks about each tool call: approve those until the app card shows.
    interface Card {
      request: { id: string; title: string }
    }
    let card: Card | undefined
    for (let i = 0; i < 6 && card === undefined; i += 1) {
      await waitFor(() => t.core.pendingAsk(turn2.turnId) !== undefined)
      const open = t.core.pendingAsk(turn2.turnId) as Card
      if (open.request.title.startsWith('Allow SIRUS to use')) card = open
      else {
        await t.core.answer(turn2.turnId, {
          kind: 'approval',
          askId: open.request.id,
          decision: 'approve_all',
        })
        await waitFor(() => {
          const next = t.core.pendingAsk(turn2.turnId) as Card | undefined
          return next?.request.id !== open.request.id
        })
      }
    }
    expect(card?.request.title).toBe("Allow SIRUS to use 'Mail'?")
    await allowReading(t, turn2.turnId)
    await collect(turn2.events)
  })

  it('an approval in one chat is not an approval in another', async () => {
    const { t } = await setup({
      enabled: true,
      script: [
        call('u1', 'use_computer', { request: 'look at Mail' }),
        call('c1', 'computer_snapshot', {}),
        say('Looked.'),
        say('Done.'),
        call('u2', 'use_computer', { request: 'look at Mail' }),
        call('c2', 'computer_snapshot', {}),
        say('Looked.'),
        say('Done.'),
      ],
    })
    const first = await t.core.sessions.create()
    const turn1 = await t.core.startTurn(first.id, { text: 'look at Mail', skill: 'chat' })
    await allowReading(t, turn1.turnId, 'once')
    await collect(turn1.events)
    const second = await t.core.sessions.create()
    const turn2 = await t.core.startTurn(second.id, { text: 'look at Mail', skill: 'chat' })
    await allowReading(t, turn2.turnId, 'once')
    await collect(turn2.events)
  })
})
