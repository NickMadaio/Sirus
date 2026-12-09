import type { CallMode } from '@sirus/contracts'
import { describe, expect, it } from 'vitest'
import { callNative, say, type ScriptedReply } from './fake-provider.testing.js'
import { approveAll, createHarness, finalOf, statsOf, typesOf } from './harness.testing.js'

const jsonCall = (name: string, args: unknown): ScriptedReply =>
  say(JSON.stringify({ action: 'tool', name, arguments: args }))
const textCall = (name: string, args: unknown): ScriptedReply =>
  say(`Working on it.\n\`\`\`tool\n${JSON.stringify({ name, arguments: args })}\n\`\`\``)

const scripts: Readonly<Record<'native' | 'json' | 'text', readonly ScriptedReply[]>> = {
  native: [
    callNative('p1', 'lookup', { item: 'pen' }),
    callNative('p2', 'compute', { a: 12, b: 12 }),
    callNative('p3', 'write_file', { path: 'total.txt', content: 'sum is 24' }),
    say('Saved the total to total.txt.'),
  ],
  json: [
    jsonCall('lookup', { item: 'pen' }),
    jsonCall('compute', { a: 12, b: 12 }),
    jsonCall('write_file', { path: 'total.txt', content: 'sum is 24' }),
    say('{"action":"final","answer":"Saved the total to total.txt."}'),
  ],
  text: [
    textCall('lookup', { item: 'pen' }),
    textCall('compute', { a: 12, b: 12 }),
    textCall('write_file', { path: 'total.txt', content: 'sum is 24' }),
    say('Saved the total to total.txt.'),
  ],
}

describe.each(['native', 'json', 'text'] as const)('runTurn in %s mode', (mode: CallMode) => {
  it('sends the turn keepAlive on every request, and none when unset', async () => {
    const withKeep = createHarness({
      mode,
      script: scripts[mode as 'native'],
      ask: approveAll,
      options: { keepAlive: 1860 },
    })
    await withKeep.run()
    expect(withKeep.provider.requests().map((r) => r.keepAlive)).toEqual([1860, 1860, 1860, 1860])
    const without = createHarness({ mode, script: scripts[mode as 'native'], ask: approveAll })
    await without.run()
    expect(without.provider.requests().every((r) => !('keepAlive' in r))).toBe(true)
  })

  it('looks up, computes and writes a file over several steps', async () => {
    const harness = createHarness({ mode, script: scripts[mode as 'native'], ask: approveAll })
    const events = await harness.run()

    expect(typesOf(events)).toEqual([
      'turn.started',
      'turn.state',
      ...['lookup', 'compute'].flatMap(() => [
        'step.started',
        'progress.note',
        'tool.call',
        'tool.result',
        'step.finished',
      ]),
      'step.started',
      'progress.note',
      'tool.call',
      'approval.request',
      'turn.state',
      'approval.verdict',
      'turn.state',
      'tool.result',
      'step.finished',
      'step.started',
      ...(mode === 'text' ? [] : ['answer.delta']),
      'step.finished',
      'final',
      'turn.state',
    ])
    expect(harness.fs.files().get('total.txt')).toBe('sum is 24')
    const deltas = events.filter((event) => event.type === 'answer.delta')
    expect(deltas.map((event) => event.text).join('')).toBe(
      mode === 'text' ? '' : 'Saved the total to total.txt.',
    )
    expect(finalOf(events)).toMatchObject({
      ending: 'answered',
      summary: 'Saved the total to total.txt.',
    })
    expect(events.at(-1)).toMatchObject({ state: 'done' })
    expect(statsOf(events)).toMatchObject({ steps: 4, toolCalls: 3, repairs: 0 })
  })

  it('sends the right request shape and feeds results back', async () => {
    const harness = createHarness({ mode, script: scripts[mode as 'native'], ask: approveAll })
    await harness.run()
    const requests = harness.provider.requests()
    expect(requests).toHaveLength(4)
    const [first, second] = requests
    expect(first?.numCtx).toBe(32768)
    expect(first?.messages[0]?.role).toBe('system')
    expect(first?.messages.at(-1)).toEqual({ role: 'user', content: 'go' })
    expect(Boolean(first?.tools)).toBe(mode === 'native')
    expect(Boolean(first?.format)).toBe(mode === 'json')
    const fed = second?.messages.at(-1)
    expect(fed?.content).toContain('price of pen is 12')
    expect(fed?.role).toBe(mode === 'native' ? 'tool' : 'user')
  })
})

describe('runTurn extras', () => {
  it('records the model and tool traffic in the trace', async () => {
    const harness = createHarness({
      script: [callNative('p1', 'lookup', { item: 'pen' }), say('done')],
    })
    await harness.run()
    const kinds = harness.trace.records().map((record) => record.kind)
    expect(kinds.filter((kind) => kind === 'model.request')).toHaveLength(2)
    expect(kinds).toEqual(
      expect.arrayContaining(['model.response', 'tool.call', 'tool.result', 'policy', 'turn']),
    )
    expect(harness.trace.records().every((record) => record.turnId === 'turn_1')).toBe(true)
  })

  it('answers directly in chatOnly mode with no tools sent', async () => {
    const harness = createHarness({ mode: 'chatOnly', script: [say('Hello there.')] })
    const events = await harness.run()
    expect(finalOf(events).summary).toBe('Hello there.')
    expect(harness.provider.requests()[0]?.tools).toBeUndefined()
  })

  it('honours a call-mode override from the input options', async () => {
    const harness = createHarness({
      mode: 'native',
      options: { callMode: 'chatOnly' },
      script: [say('Hi')],
    })
    await harness.run()
    expect(harness.provider.requests()[0]?.tools).toBeUndefined()
  })

  it('recovers a native call that leaked into text and counts the repair', async () => {
    const leaked = say('I will look it up:\n{"name": "lookup", "arguments": {"item": "pen"}}')
    const harness = createHarness({ script: [leaked, say('It costs 12.')] })
    const events = await harness.run()
    expect(events.filter((event) => event.type === 'tool.result')).toHaveLength(1)
    expect(statsOf(events).repairs).toBe(1)
    const second = harness.provider.requests()[1]
    expect(
      second?.messages.some(
        (message) => message.role === 'assistant' && message.toolCalls?.length === 1,
      ),
    ).toBe(true)
  })

  it('repairs a near-miss name and a mistyped argument, then runs the call', async () => {
    const script = [callNative('p1', 'lookupp', { item: 7 }), say('ok')]
    const events = await createHarness({ script }).run()
    expect(events.find((event) => event.type === 'tool.call')).toMatchObject({
      name: 'lookup',
      args: { item: '7' },
    })
  })

  it('gives unique ids when a provider repeats one', async () => {
    const script = [
      callNative('same', 'lookup', { item: 'a' }),
      callNative('same', 'lookup', { item: 'b' }),
      say('ok'),
    ]
    const events = await createHarness({ script }).run()
    const ids = events.flatMap((event) => (event.type === 'tool.call' ? [event.callId] : []))
    expect(new Set(ids).size).toBe(2)
  })

  it('puts history before the new message and drops old system messages', async () => {
    const harness = createHarness({ script: [say('ok')] })
    await harness.run()
    expect(harness.provider.requests()[0]?.messages).toHaveLength(2)
  })
})

describe('runTurn with a user skill', () => {
  it("shows the user's own text and skill in turn.started, and sends the model its own text", async () => {
    const harness = createHarness({
      script: [say('Done.')],
      input: {
        text: '/weekly-review for the sprint',
        modelText: 'for the sprint',
        userSkill: 'weekly-review',
      },
    })
    const events = await harness.run()
    expect(events[0]).toMatchObject({
      type: 'turn.started',
      text: '/weekly-review for the sprint',
      userSkill: 'weekly-review',
    })
    const sent = harness.provider.requests()[0]?.messages.at(-1)
    expect(sent).toMatchObject({ role: 'user', content: 'for the sprint' })
  })

  it('sends text when there is no modelText, and omits userSkill', async () => {
    const harness = createHarness({ script: [say('Done.')] })
    const events = await harness.run()
    expect(events[0]).not.toHaveProperty('userSkill')
    expect(harness.provider.requests()[0]?.messages.at(-1)).toMatchObject({ content: 'go' })
  })
})
