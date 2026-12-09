import { checkTurnStream } from '@sirus/contracts'
import { describe, expect, it } from 'vitest'
import { createMockCore, pickScript } from './mock-core.js'
import { awarenessScript } from './awareness-script.js'
import { memoryScript } from './memory-script.js'

const flush = async (times = 60): Promise<void> => {
  for (let i = 0; i < times; i += 1) await new Promise((resolve) => setTimeout(resolve, 0))
}

describe('awareness and memory scripts', () => {
  it('routes the prompts, but never over an explicit skill', () => {
    expect(pickScript({ text: 'How is my Mac doing? Find my files about budget' })).toBe(
      awarenessScript,
    )
    expect(pickScript({ text: 'remember that I like short answers', skill: 'auto' })).toBe(
      memoryScript,
    )
    expect(pickScript({ text: 'remember to fix the bug', skill: 'code' })).not.toBe(memoryScript)
  })

  it('plays the awareness turn with a path list on find_files', async () => {
    const core = createMockCore({ speed: Infinity, empty: true })
    const session = await core.createSession()
    await core.startTurn(session.id, { text: 'check my mac and find files for budget' })
    await flush()
    const { events, session: after } = await core.session(session.id)
    expect(after.state).toBe('done')
    const calls = events.flatMap((e) => (e.type === 'tool.call' ? [e.name] : []))
    expect(calls).toEqual(['system_status', 'find_files'])
    const found = events.find((e) => e.type === 'tool.result' && e.paths !== undefined)
    expect(found?.type === 'tool.result' && found.paths).toHaveLength(3)
    expect(checkTurnStream(events as never)).toEqual([])
  })

  it('plays the memory turn: remember, then an update_note card with a diff', async () => {
    const core = createMockCore({ speed: Infinity, empty: true })
    const session = await core.createSession()
    const { turnId } = await core.startTurn(session.id, { text: 'remember I like short answers' })
    await flush()
    expect((await core.session(session.id)).session.state).toBe('waiting_approval')
    await core.answer(turnId, { askId: 'ask_note', kind: 'approval', decision: 'approve_all' })
    await flush()
    const { events, session: after } = await core.session(session.id)
    expect(after.state).toBe('done')
    const card = events.find((e) => e.type === 'approval.request')
    expect(card?.type === 'approval.request' && card.request.items[0]?.diff).toContain('+++ b/')
    const names = events.flatMap((e) => (e.type === 'tool.call' ? [e.name] : []))
    expect(names).toEqual(['recall', 'remember', 'update_note'])
    expect(checkTurnStream(events as never)).toEqual([])
  })

  it('skips update_note when the card is denied', async () => {
    const core = createMockCore({ speed: Infinity, empty: true })
    const session = await core.createSession()
    const { turnId } = await core.startTurn(session.id, { text: 'remember this' })
    await flush()
    await core.answer(turnId, { askId: 'ask_note', kind: 'approval', decision: 'deny_all' })
    await flush()
    const { events } = await core.session(session.id)
    const names = events.flatMap((e) => (e.type === 'tool.call' ? [e.name] : []))
    expect(names).toEqual(['recall', 'remember'])
  })

  it('plays a skill turn when the message was sent with a user skill', async () => {
    const core = createMockCore({ speed: Infinity, empty: true })
    const session = await core.createSession()
    await core.startTurn(session.id, { text: 'for this diff', userSkill: 'commit-message' })
    await flush()
    const { events } = await core.session(session.id)
    const calls = events.flatMap((e) =>
      e.type === 'tool.call' ? [`${e.name}:${JSON.stringify(e.args)}`] : [],
    )
    expect(calls[0]).toBe('use_skill:{"name":"commit-message"}')
    expect(calls).toHaveLength(2)
    expect(checkTurnStream(events as never)).toEqual([])
  })
})
