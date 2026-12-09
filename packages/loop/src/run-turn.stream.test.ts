import { describe, expect, it } from 'vitest'
import { say, type ScriptedReply } from './fake-provider.testing.js'
import { approveAll, createHarness, finalOf } from './harness.testing.js'

const narrated: ScriptedReply = [
  { type: 'content', delta: 'Let me look that up.' },
  { type: 'toolCalls', calls: [{ id: 'p1', name: 'lookup', arguments: { item: 'pen' } }] },
  {
    type: 'done',
    stats: {
      loadDurationMs: 0,
      promptTokens: 10,
      evalTokens: 5,
      totalDurationMs: 1,
      doneReason: 'stop',
    },
  },
]

describe('runTurn streams the words as they are written', () => {
  it('sends the narration before a tool call and the answer after it, each from a restart', async () => {
    const harness = createHarness({ script: [narrated, say('A pen costs 12.')], ask: approveAll })
    const events = await harness.run()
    const marks = events.flatMap((event) => {
      if (event.type === 'tool.call') return ['tool.call']
      if (event.type !== 'answer.delta') return []
      return [`delta:${event.text}${event.reset === true ? '!' : ''}`]
    })
    expect(marks).toEqual(['delta:Let me look that up.!', 'tool.call', 'delta:A pen costs 12.!'])
    expect(finalOf(events).summary).toBe('A pen costs 12.')
  })

  it('sends nothing for a reply in a mode that writes its calls as text', async () => {
    const harness = createHarness({ mode: 'text', script: [say('Hi there.')], ask: approveAll })
    const events = await harness.run()
    expect(events.some((event) => event.type === 'answer.delta')).toBe(false)
  })

  it('sends the answer of a json reply without its wrapper', async () => {
    const harness = createHarness({
      mode: 'json',
      script: [say('{"action":"final","answer":"Hi \\"there\\"."}')],
      ask: approveAll,
    })
    const events = await harness.run()
    const text = events.flatMap((event) => (event.type === 'answer.delta' ? [event.text] : []))
    expect(text.join('')).toBe('Hi "there".')
  })
})
