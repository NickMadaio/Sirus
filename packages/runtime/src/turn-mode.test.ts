import { describe, expect, it } from 'vitest'
import { PLAN_MODE_PROMPT, modeForTurn, modePrompt } from './turn-mode.js'
import { call, collect, createTestCore, say } from './testing/harness.js'

describe('modeForTurn', () => {
  it('uses the chat mode first, then the settings default, then smart', () => {
    expect(modeForTurn({ mode: 'plan' }, { permissions: { defaultMode: 'auto' } })).toBe('plan')
    expect(modeForTurn({}, { permissions: { defaultMode: 'auto' } })).toBe('auto')
    expect(modeForTurn({}, {})).toBe('smart')
  })
})

describe('modePrompt', () => {
  it('adds the plan line in plan mode and nothing else', () => {
    expect(modePrompt('plan')).toEqual([PLAN_MODE_PROMPT])
    for (const mode of ['ask', 'smart', 'edits', 'auto'] as const) {
      expect(modePrompt(mode)).toEqual([])
    }
  })
})

describe('a chat with a permission mode', () => {
  it('stores the mode on the session and reports it in the summary', async () => {
    const t = await createTestCore({ script: [say('hi')] })
    const session = await t.core.sessions.create()
    expect(session.mode).toBeUndefined()
    const updated = await t.core.sessions.update(session.id, { mode: 'plan' })
    expect(updated.mode).toBe('plan')
    expect((await t.core.sessions.get(session.id)).session.mode).toBe('plan')
  })

  it('opens the turn with the mode and puts the plan line in the prompt', async () => {
    const t = await createTestCore({ script: [say('1. do it')] })
    const session = await t.core.sessions.create()
    await t.core.sessions.update(session.id, { mode: 'plan' })
    const turn = await t.core.startTurn(session.id, { text: 'plan it' })
    const events = await collect(turn.events)
    expect(events[0]).toMatchObject({ type: 'turn.started', permissionMode: 'plan' })
    const system = t.provider.requests()[0]?.messages.find((m) => m.role === 'system')
    expect(system?.content).toContain(PLAN_MODE_PROMPT)
  })

  it('uses the default from settings when the chat has none', async () => {
    const t = await createTestCore({
      script: [say('ok')],
      config: { permissions: { defaultMode: 'edits' } },
    })
    const session = await t.core.sessions.create()
    const turn = await t.core.startTurn(session.id, { text: 'hello' })
    const events = await collect(turn.events)
    expect(events[0]).toMatchObject({ type: 'turn.started', permissionMode: 'edits' })
    const system = t.provider.requests()[0]?.messages.find((m) => m.role === 'system')
    expect(system?.content).not.toContain(PLAN_MODE_PROMPT)
  })

  it('blocks a change in plan mode without asking, and the model is told', async () => {
    const t = await createTestCore({
      script: [call('a', 'write_file', { path: 'x.md', content: 'x' }), say('no changes')],
    })
    const session = await t.core.sessions.create()
    await t.core.sessions.update(session.id, { mode: 'plan' })
    const turn = await t.core.startTurn(session.id, { text: 'write x.md', skill: 'code' })
    const events = await collect(turn.events)
    expect(events.some((e) => e.type === 'approval.request')).toBe(false)
    const result = events.find((e) => e.type === 'tool.result')
    expect(result).toMatchObject({ status: 'denied' })
  })
})
