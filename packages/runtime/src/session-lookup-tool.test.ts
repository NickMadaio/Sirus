import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  createFixedClock,
  createSequentialIdGen,
  type ToolContext,
  type TurnEvent,
} from '@sirus/contracts'
import {
  createSessionLookupTool,
  MAX_LOOKUP_CHARS,
  MAX_LOOKUP_TURNS,
} from './session-lookup-tool.js'
import { createSessionStore } from './session-store.js'
import { tempDir } from './testing/harness.js'

const ts = '2026-12-09T10:00:00.000Z'
const ctx = {} as ToolContext
const stats = { steps: 1, toolCalls: 1, repairs: 0, promptTokens: 1, evalTokens: 1, durationMs: 1 }

function turnEvents(turnId: string, text: string, answer: string): readonly TurnEvent[] {
  const model = { provider: 'p', name: 'm' }
  const call = `${turnId}c`
  const result = {
    summary: answer,
    artifactIds: [],
    sources: [],
    assumptions: [],
    couldNotDo: [],
    ending: 'answered' as const,
    stats,
  }
  return [
    { turnId, seq: 0, ts, type: 'turn.started', mode: 'chat', model, text },
    {
      turnId,
      seq: 1,
      ts,
      type: 'tool.call',
      callId: call,
      name: 'read_file',
      label: 'Read a.txt',
      args: {},
    },
    {
      turnId,
      seq: 2,
      ts,
      type: 'tool.result',
      callId: call,
      status: 'ok',
      summary: '12 lines',
      untrusted: true,
      durationMs: 1,
    },
    { turnId, seq: 3, ts, type: 'final', result },
  ]
}

async function setup(turns: number) {
  const root = tempDir('lookup')
  const store = createSessionStore({
    dir: join(root, 'sessions'),
    trashDir: join(root, 'trash', 'sessions'),
    clock: createFixedClock(Date.parse(ts), 1),
    idGen: createSequentialIdGen(),
  })
  const session = await store.create()
  for (let n = 1; n <= turns; n += 1) {
    const id = `t${String(n)}`
    await store.appendEvents(
      session.id,
      turnEvents(id, `question ${String(n)}`, `answer ${String(n)}`),
    )
    await store.commitTurn(session.id, id, [])
  }
  const other = await store.create()
  await store.appendEvents(other.id, turnEvents('x1', 'secret from another chat', 'no'))
  await store.commitTurn(other.id, 'x1', [])
  return { store, session, tool: createSessionLookupTool({ store, sessionId: session.id }) }
}

describe('session_lookup', () => {
  it('is read-only, needs no approval, and is named for the breadcrumb', async () => {
    const { tool } = await setup(1)
    expect(tool).toMatchObject({ tier: 'auto', sideEffects: 'none' })
    expect(tool.spec.name).toBe('session_lookup')
  })

  it('returns the question, the tool lines and the answer of a turn', async () => {
    const { tool } = await setup(6)
    const result = await tool.run({ from: 5 }, ctx)
    expect(result).toMatchObject({ ok: true, untrusted: true })
    expect(result.content).toContain('--- Turn 5 ---')
    expect(result.content).toContain('User: question 5')
    expect(result.content).toContain('Tool: Read a.txt (read_file)')
    expect(result.content).toContain('-> ok: 12 lines')
    expect(result.content).toContain('Answer: answer 5')
    expect(result.content).not.toContain('question 4')
  })

  it('reads a range, and only this session', async () => {
    const { tool } = await setup(4)
    const result = await tool.run({ from: 2, to: 3 }, ctx)
    expect(result.content).toContain('question 2')
    expect(result.content).toContain('question 3')
    expect(result.content).not.toContain('secret from another chat')
  })

  it('refuses a backwards range, too many turns, and turns that do not exist', async () => {
    const { tool } = await setup(3)
    expect((await tool.run({ from: 3, to: 2 }, ctx)).ok).toBe(false)
    expect((await tool.run({ from: 1, to: 1 + MAX_LOOKUP_TURNS }, ctx)).ok).toBe(false)
    const missing = await tool.run({ from: 9 }, ctx)
    expect(missing.ok).toBe(false)
    expect(missing.content).toContain('3 turns')
  })

  it('cuts very long output', async () => {
    const { store, session, tool } = await setup(0)
    await store.appendEvents(session.id, turnEvents('big', 'q'.repeat(MAX_LOOKUP_CHARS * 2), 'a'))
    await store.commitTurn(session.id, 'big', [])
    const result = await tool.run({ from: 1 }, ctx)
    expect(result.content.length).toBeLessThan(MAX_LOOKUP_CHARS + 200)
    expect(result.content).toContain('[cut')
  })
})
