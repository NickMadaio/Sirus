import { SirusError } from '@sirus/contracts'
import { describe, expect, it } from 'vitest'
import { callNative, say } from './fake-provider.testing.js'
import { createHarness, finalOf } from './harness.testing.js'

const lookup = (item: string) => callNative(`id_${item}`, 'lookup', { item })

describe('validation retries', () => {
  it('tells the model what was wrong, then succeeds', async () => {
    const script = [
      callNative('a', 'compute', { a: 'x' }),
      callNative('b', 'compute', { a: 1, b: 2 }),
      say('3'),
    ]
    const harness = createHarness({ script })
    const events = await harness.run()
    const retry = harness.provider.requests()[1]
    expect(retry?.messages.at(-1)).toMatchObject({ role: 'tool', toolCallId: 'a' })
    expect(retry?.messages.at(-1)?.content).toContain('Invalid arguments for compute')
    expect(events.filter((event) => event.type === 'tool.result')).toHaveLength(1)
    expect(events.filter((event) => event.type === 'step.started')).toHaveLength(2)
    expect(finalOf(events).ending).toBe('answered')
    expect(harness.trace.records().some((record) => record.kind === 'validation')).toBe(true)
  })

  it('fails the step after two retries', async () => {
    const bad = (id: string) => callNative(id, 'compute', { a: 'x' })
    const harness = createHarness({ script: [bad('a'), bad('b'), bad('c'), say('never')] })
    const events = await harness.run()
    expect(harness.provider.requests()).toHaveLength(3)
    expect(events.find((event) => event.type === 'step.finished')).toMatchObject({
      status: 'failed',
    })
    expect(events.find((event) => event.type === 'error')).toMatchObject({
      error: { code: 'invalid_tool_call' },
      recoverable: false,
    })
    expect(finalOf(events)).toMatchObject({ ending: 'failed' })
    expect(finalOf(events).summary).toContain('after 2 retries')
    expect(events.at(-1)).toMatchObject({ state: 'failed' })
  })

  it('retries an unknown tool, and tells the others in the reply they were skipped', async () => {
    const calls = {
      type: 'toolCalls' as const,
      calls: [
        { id: 'a', name: 'nonexistent_tool', arguments: {} },
        { id: 'b', name: 'lookup', arguments: { item: 'pen' } },
      ],
    }
    const done = {
      type: 'done' as const,
      stats: {
        loadDurationMs: 0,
        promptTokens: 1,
        evalTokens: 1,
        totalDurationMs: 0,
        doneReason: 'tool_calls' as const,
      },
    }
    const harness = createHarness({ script: [[calls, done], say('ok')] })
    const events = await harness.run()
    const sent = harness.provider.requests()[1]?.messages.slice(-2)
    expect(sent?.[0]?.content).toContain('Unknown tool')
    expect(sent?.[1]?.content).toContain('Not run')
    expect(events.some((event) => event.type === 'tool.call')).toBe(false)
  })

  it('retries an empty or unparsable reply in json mode', async () => {
    const harness = createHarness({
      mode: 'json',
      script: [say('nope'), say('{"action":"final","answer":"ok"}')],
    })
    const events = await harness.run()
    expect(finalOf(events).summary).toBe('ok')
    const sent = harness.provider.requests()[1]?.messages.at(-1)
    expect(sent).toMatchObject({ role: 'user' })
    expect(sent?.content).toContain('not valid JSON')
  })
})

describe('loop guard', () => {
  it('warns on the second identical call and aborts on the third', async () => {
    const harness = createHarness({
      script: [lookup('pen'), lookup('pen'), lookup('pen'), say('never')],
    })
    const events = await harness.run()
    const secondResult = harness.provider.requests()[2]?.messages.at(-1)
    expect(secondResult?.content).toContain('you already made this exact call')
    expect(harness.provider.requests()[1]?.messages.at(-1)?.content).not.toContain('already made')
    expect(events.filter((event) => event.type === 'tool.result')).toHaveLength(2)
    expect(events.find((event) => event.type === 'error')).toMatchObject({
      error: { code: 'loop_detected' },
    })
    expect(finalOf(events)).toMatchObject({ ending: 'loop_detected' })
    expect(finalOf(events).summary).toContain('same call to lookup')
    expect(finalOf(events).summary).toContain('Done so far: lookup x2')
    expect(events.at(-1)).toMatchObject({ state: 'failed' })
  })

  it('treats reordered keys as the same call but different values as different', async () => {
    const script = [
      callNative('a', 'compute', { a: 1, b: 2 }),
      callNative('b', 'compute', { b: 2, a: 1 }),
      callNative('c', 'compute', { a: 1, b: 3 }),
      callNative('d', 'compute', { b: 2, a: 1 }),
      say('never'),
    ]
    const events = await createHarness({ script }).run()
    expect(finalOf(events).ending).toBe('loop_detected')
    expect(events.filter((event) => event.type === 'tool.result')).toHaveLength(3)
  })
})

describe('step cap', () => {
  it('stops with a summary of what was done', async () => {
    const script = ['a', 'b', 'c', 'd'].map(lookup)
    const harness = createHarness({ script, options: { stepCap: 2 } })
    const events = await harness.run()
    expect(harness.provider.requests()).toHaveLength(2)
    expect(events.find((event) => event.type === 'error')).toMatchObject({
      error: { code: 'step_cap' },
    })
    const result = finalOf(events)
    expect(result.ending).toBe('step_cap')
    expect(result.summary).toContain('Stopped after 2 steps')
    expect(result.summary).toContain('Done so far: lookup x2')
    expect(result.couldNotDo).toHaveLength(1)
  })

  it('uses the tier default when no cap is given', async () => {
    const script = Array.from({ length: 16 }, (_, index) => lookup(`item${String(index)}`))
    const events = await createHarness({ script }).run()
    expect(finalOf(events).summary).toContain('Stopped after 15 steps')
  })
})

describe('tool timeout and failure', () => {
  it('turns a timeout into an error result and carries on', async () => {
    const harness = createHarness({ script: [callNative('a', 'slow', {}), say('It timed out.')] })
    const events = await harness.run()
    expect(events.find((event) => event.type === 'tool.result')).toMatchObject({
      status: 'error',
      error: { code: 'timeout' },
    })
    expect(harness.provider.requests()[1]?.messages.at(-1)?.content).toContain('Error (timeout)')
    expect(finalOf(events).ending).toBe('answered')
  })

  it('reports a provider failure as error and final, never a throw', async () => {
    const harness = createHarness({ script: [] })
    const events = await harness.run()
    expect(events.find((event) => event.type === 'error')).toMatchObject({
      error: { code: 'internal' },
    })
    expect(finalOf(events).ending).toBe('failed')
  })

  it('keeps a provider error code and its retryable flag out of the stream as data', async () => {
    const provider = createHarness({ script: [] }).provider
    const failing = {
      ...provider,
      chat: () => {
        throw new SirusError('provider_unreachable', 'down')
      },
    }
    const harness = createHarness({ script: [], deps: { provider: failing } })
    const events = await harness.run()
    expect(events.find((event) => event.type === 'error')).toMatchObject({
      error: { code: 'provider_unreachable' },
    })
  })
})
