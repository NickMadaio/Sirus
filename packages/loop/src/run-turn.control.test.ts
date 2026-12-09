import {
  SirusError,
  createToolRegistry,
  defineTool,
  type ToolResult,
  type TurnCommand,
} from '@sirus/contracts'
import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { callNative, say } from './fake-provider.testing.js'
import { approveAll, createHarness, finalOf, statsOf, typesOf } from './harness.testing.js'

const at = (command: Record<string, unknown>): TurnCommand =>
  ({ turnId: 'turn_1', ts: '2026-12-09T00:00:00.000Z', ...command }) as TurnCommand

/** An inbox that hands out one batch of commands per drain, then nothing. */
const batches = (...queue: readonly (readonly TurnCommand[])[]) => {
  let index = 0
  return () => queue[index++] ?? []
}

const lookup = (item: string) => callNative(`id_${item}`, 'lookup', { item })

describe('cancellation', () => {
  it('stops the provider stream and ends cancelled, without an error event', async () => {
    const controller = new AbortController()
    const harness = createHarness({ script: [{ hang: true }], signal: controller.signal })
    setTimeout(() => {
      controller.abort()
    }, 10)
    const events = await harness.run()
    expect(harness.provider.closed()).toBe(true)
    expect(typesOf(events)).toEqual([
      'turn.started',
      'turn.state',
      'step.started',
      'answer.delta',
      'step.finished',
      'final',
      'turn.state',
    ])
    expect(finalOf(events).ending).toBe('cancelled')
    expect(events.at(-1)).toMatchObject({ state: 'cancelled' })
  })

  it('never calls the provider when already aborted', async () => {
    const controller = new AbortController()
    controller.abort()
    const harness = createHarness({ script: [say('no')], signal: controller.signal })
    const events = await harness.run()
    expect(harness.provider.requests()).toHaveLength(0)
    expect(finalOf(events).ending).toBe('cancelled')
  })

  it('ends on a cancel command with its reason', async () => {
    const harness = createHarness({
      script: [say('no')],
      inbox: batches([at({ type: 'cancel', reason: 'changed my mind' })]),
    })
    const events = await harness.run()
    expect(finalOf(events).summary).toContain('changed my mind')
    expect(finalOf(events).ending).toBe('cancelled')
    const plain = createHarness({ script: [say('no')], inbox: batches([at({ type: 'cancel' })]) })
    expect(finalOf(await plain.run()).summary).toBe('Cancelled. Nothing was done yet.')
  })

  it('cancels while a tool is running and still closes its card', async () => {
    const controller = new AbortController()
    const waiter = defineTool({
      name: 'waiter',
      description: 'Waits.',
      inputSchema: z.object({}),
      tier: 'auto',
      sideEffects: 'none',
      run: () => {
        controller.abort()
        return new Promise<ToolResult<never>>(() => undefined)
      },
    })
    const harness = createHarness({
      script: [callNative('a', 'waiter', {}), say('no')],
      signal: controller.signal,
      deps: { tools: createToolRegistry([waiter]) },
    })
    const events = await harness.run()
    expect(events.find((event) => event.type === 'tool.result')).toMatchObject({
      status: 'cancelled',
    })
    expect(finalOf(events).ending).toBe('cancelled')
  })

  it('gives every call of a reply one result when a cancel hits between tools', async () => {
    const controller = new AbortController()
    const first = defineTool({
      name: 'first',
      description: 'Cancels the turn as it finishes.',
      inputSchema: z.object({}),
      tier: 'auto',
      sideEffects: 'none',
      run: () => {
        controller.abort()
        return Promise.resolve({ ok: true as const, content: 'done', untrusted: false })
      },
    })
    const second = defineTool({
      name: 'second',
      description: 'Never reached.',
      inputSchema: z.object({}),
      tier: 'auto',
      sideEffects: 'none',
      run: () => Promise.resolve({ ok: true as const, content: 'x', untrusted: false }),
    })
    const harness = createHarness({
      script: [
        [
          {
            type: 'toolCalls',
            calls: [
              { id: 'c1', name: 'first', arguments: {} },
              { id: 'c2', name: 'second', arguments: {} },
              { id: 'c3', name: 'second', arguments: { n: 1 } },
            ],
          },
          {
            type: 'done',
            stats: {
              loadDurationMs: 0,
              promptTokens: 1,
              evalTokens: 1,
              totalDurationMs: 1,
              doneReason: 'stop',
            },
          },
        ],
      ],
      signal: controller.signal,
      deps: { tools: createToolRegistry([first, second]) },
    })
    const events = await harness.run()
    const results = events.flatMap((e) => (e.type === 'tool.result' ? [e] : []))
    expect(results.map((r) => [r.callId, r.status])).toEqual([
      ['c1', 'ok'],
      ['c2', 'cancelled'],
      ['c3', 'cancelled'],
    ])
    expect(results[1]?.error?.code).toBe('cancelled')
    expect(finalOf(events).ending).toBe('cancelled')
  })

  it('closes the step when it throws', async () => {
    const harness = createHarness({ script: [{ fail: new SirusError('internal', 'boom') }] })
    const events = await harness.run()
    expect(typesOf(events).filter((t) => t === 'step.finished')).toHaveLength(1)
    expect(events.find((e) => e.type === 'step.finished')).toMatchObject({ status: 'failed' })
  })

  it('cancels while waiting for the user to answer', async () => {
    const controller = new AbortController()
    const ask = (_request: unknown, signal: AbortSignal) =>
      new Promise<never>((_resolve, reject) => {
        signal.addEventListener('abort', () => {
          reject(new SirusError('cancelled', 'Cancelled'))
        })
        controller.abort()
      })
    const harness = createHarness({
      script: [callNative('a', 'write_file', { path: 'a', content: 'b' }), say('no')],
      signal: controller.signal,
      deps: { ask },
    })
    const events = await harness.run()
    expect(finalOf(events).ending).toBe('cancelled')
    expect(harness.fs.files().size).toBe(0)
  })
})

describe('steering', () => {
  it('appends a steering message at the next step boundary', async () => {
    const harness = createHarness({
      script: [lookup('a'), say('Switched.')],
      inbox: batches([], [at({ type: 'message', text: 'actually use blue' })]),
    })
    await harness.run()
    expect(
      harness.provider.requests()[0]?.messages.some((m) => m.content === 'actually use blue'),
    ).toBe(false)
    expect(harness.provider.requests()[1]?.messages.at(-1)).toEqual({
      role: 'user',
      content: 'actually use blue',
    })
  })

  it('applies a plan edit as an event and a message', async () => {
    const steps = [{ id: 's1', title: 'Only this', status: 'pending' as const }]
    const harness = createHarness({
      script: [say('ok')],
      inbox: batches([
        at({ type: 'plan.edit', instruction: 'skip pricing', steps }),
        at({ type: 'plan.edit', instruction: 'and more' }),
      ]),
    })
    const events = await harness.run()
    expect(events.find((event) => event.type === 'plan.updated')).toMatchObject({ plan: { steps } })
    expect(events.filter((event) => event.type === 'plan.updated')).toHaveLength(1)
    const text = harness.provider
      .requests()[0]
      ?.messages.map((m) => m.content)
      .join('\n')
    expect(text).toContain('skip pricing')
    expect(text).toContain('Only this (pending)')
  })

  it('ignores commands the loop does not act on', async () => {
    const answer = { questionId: 'q', text: 'hi', source: 'user' as const }
    const harness = createHarness({
      script: [say('ok')],
      inbox: batches([at({ type: 'answer', answer })]),
    })
    const events = await harness.run()
    expect(finalOf(events).ending).toBe('answered')
    expect(harness.provider.requests()[0]?.messages).toHaveLength(2)
  })

  it('holds while paused until resumed', async () => {
    const harness = createHarness({
      script: [say('resumed')],
      inbox: batches(
        [at({ type: 'pause' })],
        [at({ type: 'message', text: 'still here' })],
        [at({ type: 'resume' })],
      ),
    })
    const events = await harness.run()
    const states = events.filter((event) => event.type === 'turn.state').map((event) => event.state)
    expect(states).toEqual(['working', 'paused', 'working', 'done'])
    expect(harness.provider.requests()[0]?.messages.at(-1)?.content).toBe('still here')
  })

  it('treats takeover like a pause', async () => {
    const harness = createHarness({
      script: [say('back')],
      inbox: batches([at({ type: 'takeover.begin' })], [at({ type: 'takeover.end' })]),
    })
    const events = await harness.run()
    expect(events.filter((event) => event.type === 'turn.state').map((e) => e.state)).toContain(
      'paused',
    )
  })

  it('can be cancelled while paused, by command or by abort', async () => {
    const byCommand = createHarness({
      script: [say('no')],
      inbox: batches([at({ type: 'pause' })], [at({ type: 'cancel' })]),
    })
    expect(finalOf(await byCommand.run()).ending).toBe('cancelled')
    const controller = new AbortController()
    const byAbort = createHarness({
      script: [say('no')],
      signal: controller.signal,
      inbox: batches([at({ type: 'pause' })]),
    })
    setTimeout(() => {
      controller.abort()
    }, 10)
    expect(finalOf(await byAbort.run()).ending).toBe('cancelled')
  })
})

describe('result of a long turn', () => {
  it('counts steps, calls, repairs and tokens', async () => {
    const script = [callNative('a', 'compute', { a: '1', b: '2' }), say('3')]
    const events = await createHarness({ script, ask: approveAll }).run()
    expect(statsOf(events)).toMatchObject({
      steps: 2,
      toolCalls: 1,
      repairs: 1,
      promptTokens: 20,
      evalTokens: 10,
    })
    expect(statsOf(events).durationMs).toBeGreaterThanOrEqual(0)
    expect(events.at(-1)).not.toHaveProperty('reason')
  })
})
