import { SirusError } from '@sirus/contracts'
import { describe, expect, it } from 'vitest'
import { RETRY_NUDGE } from './attempt.js'
import {
  callNative,
  callNativeWith,
  say,
  sayWith,
  type ScriptedReply,
} from './fake-provider.testing.js'
import { createHarness, finalOf, resultsOf, statsOf, typesOf } from './harness.testing.js'

const EOF_ERROR = new SirusError('internal', 'Runtime returned HTTP 500: {"error":"EOF"}', {
  retryable: true,
  details: { status: 500 },
})

const lastUserText = (messages: readonly { role: string; content: string }[]): string =>
  messages.findLast((m) => m.role === 'user')?.content ?? ''

describe('retrying a retryable provider error (S1 4.2)', () => {
  it('retries once with a nudge, counts it, and traces it', async () => {
    const harness = createHarness({ script: [{ fail: EOF_ERROR }, say('All done.')] })
    const events = await harness.run()
    const requests = harness.provider.requests()
    expect(requests).toHaveLength(2)
    expect(lastUserText(requests[1]?.messages ?? [])).toBe(RETRY_NUDGE)
    expect(RETRY_NUDGE).toContain('do not use XML tags')
    expect(finalOf(events)).toMatchObject({ ending: 'answered', summary: 'All done.' })
    expect(statsOf(events).repairs).toBe(1)
    const retry = harness.trace.records().find((r) => r.kind === 'repair')
    expect(retry?.data).toMatchObject({ kind: 'provider-retry', code: 'internal' })
  })

  it('fails honestly when the retry fails too', async () => {
    const harness = createHarness({ script: [{ fail: EOF_ERROR }, { fail: EOF_ERROR }] })
    const events = await harness.run()
    expect(harness.provider.requests()).toHaveLength(2)
    expect(finalOf(events).ending).toBe('failed')
    expect(typesOf(events)).toContain('error')
  })

  it('does not retry an error that is not retryable', async () => {
    const harness = createHarness({
      script: [{ fail: new SirusError('model_not_found', 'gone') }, say('never')],
    })
    const events = await harness.run()
    expect(harness.provider.requests()).toHaveLength(1)
    expect(finalOf(events).ending).toBe('failed')
  })

  it('retries only once per step, even across validation retries', async () => {
    const harness = createHarness({
      script: [{ fail: EOF_ERROR }, say(''), { fail: EOF_ERROR }, say('never')],
    })
    const events = await harness.run()
    expect(harness.provider.requests()).toHaveLength(3)
    expect(finalOf(events).ending).toBe('failed')
  })

  it('gives each new step its own retry', async () => {
    const script: readonly ScriptedReply[] = [
      { fail: EOF_ERROR },
      callNative('c1', 'lookup', { item: 'pen' }),
      { fail: EOF_ERROR },
      say('Pen costs 12.'),
    ]
    const events = await createHarness({ script }).run()
    expect(finalOf(events)).toMatchObject({ ending: 'answered' })
    expect(statsOf(events).repairs).toBe(2)
  })
})

describe('request shape per mode (S1 4.1, 4.4)', () => {
  const jsonScript = [
    say('{"action":"tool","name":"lookup","arguments":{"item":"pen"}}'),
    say('{"action":"final","answer":"ok"}'),
  ]

  it('json mode never sends tools together with format', async () => {
    const harness = createHarness({ mode: 'json', script: jsonScript })
    await harness.run()
    const requests = harness.provider.requests()
    expect(requests.length).toBeGreaterThan(1)
    for (const request of requests) {
      expect(request.format).toBeDefined()
      expect(request).not.toHaveProperty('tools')
    }
  })

  it('native mode never sends format', async () => {
    const harness = createHarness({
      mode: 'native',
      script: [callNative('c1', 'lookup', { item: 'pen' }), say('ok')],
    })
    await harness.run()
    for (const request of harness.provider.requests()) {
      expect(request).not.toHaveProperty('format')
      expect(request.tools?.length).toBeGreaterThan(0)
    }
  })

  it('json mode sends think:false to a model whose thinking can be switched off', async () => {
    const harness = createHarness({
      mode: 'json',
      profile: { thinking: 'optional', jsonWithThinkOk: true },
      script: jsonScript,
    })
    await harness.run()
    for (const request of harness.provider.requests()) expect(request.think).toBe(false)
  })

  it('json mode sends no think at all to a model that does not think', async () => {
    const harness = createHarness({
      mode: 'json',
      profile: { thinking: 'none', thinkLevels: [] },
      script: jsonScript,
    })
    await harness.run()
    for (const request of harness.provider.requests()) expect(request).not.toHaveProperty('think')
  })

  it('json mode asks a forced-thinking model for the lowest level it takes', async () => {
    const harness = createHarness({
      mode: 'json',
      profile: { thinking: 'forced', thinkLevels: ['low', 'medium', 'high'] },
      script: jsonScript,
    })
    await harness.run()
    for (const request of harness.provider.requests()) expect(request.think).toBe('low')
  })

  it('native mode switches thinking off for a model that can (MCP smoke: 135 s for "hi")', async () => {
    const harness = createHarness({ mode: 'native', script: [say('hi')] })
    await harness.run()
    expect(harness.provider.requests()[0]).toHaveProperty('think', false)
  })
})

describe('a reply cut off at the window (S1 4.3)', () => {
  it('does not treat done_reason length as a final answer', async () => {
    const harness = createHarness({
      script: [sayWith('The answer is 4', { doneReason: 'length' })],
    })
    const events = await harness.run()
    const final = finalOf(events)
    expect(final.ending).toBe('failed')
    expect(final.summary).toContain('context window')
    expect(final.summary).toContain('The answer is 4')
    expect(final.couldNotDo.join(' ')).toContain('filled up')
    const error = events.find((event) => event.type === 'error')
    expect(error).toMatchObject({ error: { code: 'context_overflow' } })
  })

  it('does not run a tool call from a truncated reply', async () => {
    const harness = createHarness({
      script: [callNativeWith('c1', 'lookup', { item: 'pen' }, { doneReason: 'length' })],
    })
    const events = await harness.run()
    expect(resultsOf(events)).toHaveLength(0)
    expect(typesOf(events)).not.toContain('tool.call')
    expect(finalOf(events).ending).toBe('failed')
  })

  it('treats prompt plus eval tokens at the window as truncated, whatever the reason', async () => {
    const harness = createHarness({
      options: { numCtx: 100 },
      script: [sayWith('Almost', { doneReason: 'stop', promptTokens: 90, evalTokens: 10 })],
    })
    const events = await harness.run()
    expect(finalOf(events).ending).toBe('failed')
    expect(harness.trace.records().some((r) => r.kind === 'guard')).toBe(true)
  })

  it('accepts a reply that stays below the window', async () => {
    const harness = createHarness({
      options: { numCtx: 100 },
      script: [sayWith('Fine', { promptTokens: 60, evalTokens: 39 })],
    })
    expect(finalOf(await harness.run()).ending).toBe('answered')
  })

  it('says so honestly when the cut-off reply was empty', async () => {
    const events = await createHarness({
      script: [sayWith('', { doneReason: 'length' })],
    }).run()
    expect(finalOf(events).summary).toContain('The reply was empty.')
  })
})

describe('no fabricated repairs (S1 3.2, 5.4)', () => {
  const placeholderText = 'CALL: {"name":"book_table","arguments":{...}}'

  it('sends the S1 placeholder call back to the model instead of running or answering it', async () => {
    const harness = createHarness({
      mode: 'text',
      script: [say(placeholderText), say('I need the restaurant, date and party size first.')],
    })
    const events = await harness.run()
    expect(typesOf(events)).not.toContain('tool.call')
    const second = harness.provider.requests()[1]
    expect(lastUserText(second?.messages ?? [])).toContain('placeholder')
    expect(finalOf(events).summary).toBe('I need the restaurant, date and party size first.')
  })

  it('does the same in json mode and for a leaked call in native mode', async () => {
    for (const mode of ['json', 'native'] as const) {
      const text =
        mode === 'json'
          ? '{"action":"tool","name":"book_table","arguments":{...}}'
          : placeholderText
      const answer =
        mode === 'json' ? '{"action":"final","answer":"Which restaurant?"}' : 'Which restaurant?'
      const harness = createHarness({ mode, script: [say(text), say(answer)] })
      const events = await harness.run()
      expect(typesOf(events)).not.toContain('tool.call')
      expect(finalOf(events).summary).toBe('Which restaurant?')
    }
  })

  it('never fills missing arguments: an empty {} for required params is an error to the model', async () => {
    const harness = createHarness({
      mode: 'native',
      script: [
        callNative('c1', 'book_table', {}),
        say('Which restaurant, date, time and party size?'),
      ],
    })
    const events = await harness.run()
    expect(typesOf(events)).not.toContain('tool.call')
    const feedback = harness.provider.requests()[1]?.messages.findLast((m) => m.role === 'tool')
    expect(feedback?.content).toContain('Invalid arguments for book_table')
  })

  it('rejects a call whose argument values are placeholders', async () => {
    const args = {
      restaurant: '<restaurant name>',
      party: 2,
      date: '...',
      time: '7pm',
      name: 'Sam',
    }
    const harness = createHarness({
      mode: 'native',
      script: [callNative('c1', 'book_table', args), say('Need real details.')],
    })
    const events = await harness.run()
    expect(typesOf(events)).not.toContain('tool.call')
    const feedback = harness.provider.requests()[1]?.messages.findLast((m) => m.role === 'tool')
    expect(feedback?.content).toContain('placeholder')
  })
})
