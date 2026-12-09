import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { checkTurnStream, type TurnEvent } from '@sirus/contracts'
import { describe, expect, it } from 'vitest'
import { collect, createTestCore, say } from './testing/harness.js'

describe('answer.delta is live only', () => {
  async function run() {
    const t = await createTestCore({ script: [say('Hello there, friend.')] })
    const heard: TurnEvent[] = []
    t.core.subscribe((event) => {
      if (event.type === 'turn') heard.push(event.event)
    })
    const session = await t.core.sessions.create()
    const turn = await t.core.startTurn(session.id, { text: 'hi' })
    const fed = await collect(turn.events)
    return { t, sessionId: session.id, heard, fed }
  }

  it('is published to subscribers only, with a seq that leaves the numbering gapless', async () => {
    const { heard, fed } = await run()
    expect(heard.some((event) => event.type === 'answer.delta')).toBe(true)
    expect(fed.some((event) => event.type === 'answer.delta')).toBe(false)
    expect(checkTurnStream(fed)).toEqual([])
    const kept = heard.filter((event) => event.type !== 'answer.delta')
    expect(checkTurnStream(kept)).toEqual([])
    const delta = heard.find((event) => event.type === 'answer.delta')
    const before = heard.slice(0, heard.indexOf(delta as TurnEvent))
    expect(delta?.seq).toBe(before.at(-1)?.seq ?? 0)
  })

  it('is not saved in the session log or the trace', async () => {
    const { t, sessionId } = await run()
    const { events } = await t.core.sessions.get(sessionId)
    expect(events.some((event) => event.type === 'answer.delta')).toBe(false)
    expect(checkTurnStream(events)).toEqual([])
    const traces = join(t.dataDir, 'traces')
    const files = readdirSync(traces, { recursive: true, withFileTypes: true }).filter((entry) =>
      entry.isFile(),
    )
    const text = files
      .map((entry) => readFileSync(join(entry.parentPath, entry.name), 'utf8'))
      .join('')
    expect(text).toContain('turn.started')
    expect(text).not.toContain('answer.delta')
  })
})
