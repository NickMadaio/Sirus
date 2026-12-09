import { TurnEventSchema } from '@sirus/contracts'
import { checkTurnStream } from '@sirus/contracts'
import { describe, expect, it, vi } from 'vitest'
import { createMockCore, pickScript } from './mock-core.js'
import { codeScript } from './code-script.js'
import { researchScript } from './research-script.js'

const flush = async (times = 40): Promise<void> => {
  for (let i = 0; i < times; i += 1) await new Promise((resolve) => setTimeout(resolve, 0))
}

describe('seed', () => {
  it('starts with projects, models, settings and finished sessions', async () => {
    const core = createMockCore({ speed: Infinity })
    expect((await core.projects()).map((p) => p.name)).toEqual(['Inbox', 'Research', 'Code'])
    expect((await core.models()).length).toBeGreaterThan(1)
    expect((await core.settings()).shortcut).toBe('Control+Option+Space')
    expect((await core.health()).ok).toBe(true)
    const sessions = await core.sessions()
    expect(sessions.map((s) => s.state)).toContain('done')
    expect(await core.sessions('p_code')).toHaveLength(1)
  })

  it('seeded sessions replay as valid, complete turn streams', async () => {
    const core = createMockCore({ speed: Infinity })
    const { events } = await core.session('s_seed_1')
    expect(events.length).toBeGreaterThan(20)
    for (const event of events) expect(TurnEventSchema.safeParse(event).success).toBe(true)
    expect(events.at(-1)?.type).toBe('turn.state')
  })
})

describe('scripts', () => {
  it('routes by skill and by wording', () => {
    expect(pickScript({ text: 'x', skill: 'code' })).toBe(codeScript)
    expect(pickScript({ text: 'x', skill: 'research' })).toBe(researchScript)
    expect(pickScript({ text: 'fix the build' })).toBe(codeScript)
    expect(pickScript({ text: 'compare things', skill: 'auto' })).toBe(researchScript)
  })
})

describe('turns', () => {
  it('plays a code turn to the end and updates the session', async () => {
    const core = createMockCore({ speed: Infinity, empty: true })
    const seen: string[] = []
    core.stream(
      (envelope) => seen.push(envelope.event.type),
      () => undefined,
    )
    const session = await core.createSession({ title: 'New chat' })
    const { turnId } = await core.startTurn(session.id, { text: 'fix the bug' })
    await flush()
    const detail = await core.session(session.id)
    expect(detail.session.state).toBe('done')
    expect(detail.session.title).toBe('fix the bug')
    expect(seen).toContain('final')
    expect(seen.indexOf('answer.delta')).toBeGreaterThan(-1)
    expect(seen.indexOf('answer.delta')).toBeLessThan(seen.indexOf('final'))
    expect(detail.events.every((event) => event.turnId === turnId)).toBe(true)
    expect(checkTurnStream(detail.events as never)).toEqual([])
  })

  it('pauses for an approval and continues with the answer', async () => {
    const core = createMockCore({ speed: Infinity, empty: true })
    const session = await core.createSession()
    const { turnId } = await core.startTurn(session.id, { text: 'research things' })
    await flush()
    expect((await core.session(session.id)).session.state).toBe('waiting_approval')
    await expect(core.startTurn(session.id, { text: 'again' })).rejects.toMatchObject({
      status: 409,
    })
    await core.answer(turnId, { askId: 'ask_1', kind: 'approval', text: 'no, only these two' })
    await flush()
    const { events, session: after } = await core.session(session.id)
    expect(after.state).toBe('done')
    const verdict = events.find((event) => event.type === 'approval.verdict')
    expect(verdict?.type === 'approval.verdict' && verdict.verdict.decision).toBe('partial')
    await expect(
      core.answer(turnId, { askId: 'x', kind: 'approval', decision: 'approve_all' }),
    ).rejects.toMatchObject({
      code: 'no_pending_ask',
    })
  })

  it.each([
    ['approve_all', 'approve_all'],
    ['deny_all', 'deny_all'],
  ] as const)('maps %s', async (decision, expected) => {
    const core = createMockCore({ speed: Infinity, empty: true })
    const session = await core.createSession()
    const { turnId } = await core.startTurn(session.id, {
      text: 'research things',
      skill: 'research',
    })
    await flush()
    await core.answer(turnId, { askId: 'ask_1', kind: 'approval', decision })
    await flush()
    const events = (await core.session(session.id)).events
    const verdict = events.find((event) => event.type === 'approval.verdict')
    expect(verdict?.type === 'approval.verdict' && verdict.verdict.decision).toBe(expected)
  })

  it('maps a partial decision and a question answer', async () => {
    const core = createMockCore({ speed: Infinity, empty: true })
    const session = await core.createSession()
    const { turnId } = await core.startTurn(session.id, { text: 'research', skill: 'research' })
    await flush()
    await core.answer(turnId, {
      askId: 'ask_1',
      kind: 'approval',
      decision: 'partial',
      itemIds: ['i1'],
    })
    await flush()
    const verdict = (await core.session(session.id)).events.find(
      (e) => e.type === 'approval.verdict',
    )
    expect(verdict?.type === 'approval.verdict' && verdict.verdict.decision).toBe('partial')
  })

  it('cancels a turn waiting on an approval', async () => {
    const core = createMockCore({ speed: Infinity, empty: true })
    const session = await core.createSession()
    const { turnId } = await core.startTurn(session.id, { text: 'research', skill: 'research' })
    await flush()
    await core.cancel(turnId)
    await flush()
    const detail = await core.session(session.id)
    expect(detail.session.state).toBe('cancelled')
    expect(detail.events.some((e) => e.type === 'final' && e.result.ending === 'cancelled')).toBe(
      true,
    )
  })

  it('accepts steering and rejects unknown ids', async () => {
    const core = createMockCore({ speed: Infinity, empty: true })
    const session = await core.createSession()
    const { turnId } = await core.startTurn(session.id, { text: 'research', skill: 'research' })
    await expect(core.steer(turnId, 'focus on speed')).resolves.toEqual({ accepted: true })
    await expect(core.cancel('nope')).rejects.toMatchObject({ status: 404 })
    await expect(core.session('nope')).rejects.toMatchObject({ status: 404 })
    await expect(core.startTurn('nope', { text: 'x' })).rejects.toMatchObject({ status: 404 })
  })
})

describe('sessions and settings', () => {
  it('creates, renames and moves sessions, notifying listeners', async () => {
    const core = createMockCore({ speed: Infinity, empty: true })
    const updates: string[] = []
    const statuses: string[] = []
    const close = core.stream(
      () => undefined,
      (s) => updates.push(`${s.id}:${s.projectId}`),
      { onStatus: (s) => statuses.push(s) },
    )
    const created = await core.createSession({ projectId: 'p_code', title: 'A' })
    const moved = await core.patchSession(created.id, { title: 'B', projectId: 'p_research' })
    expect(moved).toMatchObject({ title: 'B', projectId: 'p_research' })
    expect(updates).toHaveLength(2)
    close()
    await flush(1)
    expect(statuses).toEqual(['open', 'closed'])
  })

  it('deletes an idle session, refuses a running one, and 404s an unknown one', async () => {
    const core = createMockCore({ speed: Infinity, empty: true })
    const idle = await core.createSession({ title: 'Old' })
    await core.deleteSession(idle.id)
    expect((await core.sessions()).map((s) => s.id)).not.toContain(idle.id)
    await expect(core.session(idle.id)).rejects.toMatchObject({ status: 404 })
    await expect(core.deleteSession(idle.id)).rejects.toMatchObject({ status: 404 })
  })

  it('refuses to delete a chat whose turn is running', async () => {
    const core = createMockCore({ speed: 1, empty: true })
    const busy = await core.createSession()
    const { turnId } = await core.startTurn(busy.id, { text: 'research', skill: 'research' })
    await vi.waitFor(async () => {
      expect((await core.sessions())[0]?.state).not.toBe('idle')
    })
    await expect(core.deleteSession(busy.id)).rejects.toMatchObject({ status: 409 })
    await core.cancel(turnId)
  })

  it('saves settings', async () => {
    const core = createMockCore({ speed: Infinity, empty: true })
    const saved = await core.putSettings({ ...(await core.settings()), orchestrator: true })
    expect(saved.orchestrator).toBe(true)
    expect((await core.settings()).orchestrator).toBe(true)
  })

  it('plays live with real timers at high speed', async () => {
    const core = createMockCore({ speed: 400, empty: true })
    const session = await core.createSession()
    await core.startTurn(session.id, { text: 'fix a test' })
    await new Promise((resolve) => setTimeout(resolve, 400))
    expect((await core.session(session.id)).session.state).toBe('done')
  })
})

describe('mock unloadModel', () => {
  it('unloads a model SIRUS loaded, and refuses one it did not', async () => {
    const core = createMockCore({ speed: Infinity })
    expect((await core.models()).find((m) => m.name === 'qwen3:32b')?.ownedBySirus).toBe(true)
    expect(await core.unloadModel('qwen3:32b')).toEqual({ unloaded: true, model: 'qwen3:32b' })
    expect((await core.models()).find((m) => m.name === 'qwen3:32b')?.loaded).toBe(false)
    await expect(core.unloadModel('gemma3:12b')).rejects.toMatchObject({ status: 409 })
  })
})
