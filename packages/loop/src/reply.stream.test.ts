import { describe, expect, it } from 'vitest'
import type { ProviderChunk, TurnEventPayload } from '@sirus/contracts'
import { filterFor } from './stream-filter.js'
import { streamReply } from './reply.js'

const done: ProviderChunk = {
  type: 'done',
  stats: {
    loadDurationMs: 0,
    promptTokens: 1,
    evalTokens: 1,
    totalDurationMs: 1,
    doneReason: 'stop',
  },
}

async function* chunks(...items: readonly ProviderChunk[]): AsyncGenerator<ProviderChunk> {
  await Promise.resolve()
  for (const item of items) yield item
}

const content = (delta: string): ProviderChunk => ({ type: 'content', delta })

/** Run `streamReply` to its end; returns the deltas it sent and the reply it returned. */
async function drain(
  source: AsyncIterable<ProviderChunk>,
  options: { readonly times: readonly number[]; readonly signal?: AbortSignal },
) {
  let tick = 0
  const gen = streamReply(source, options.signal ?? new AbortController().signal, {
    filter: filterFor('plain'),
    now: () => options.times[tick++] ?? Number.MAX_SAFE_INTEGER,
    minIntervalMs: 50,
  })
  const events: TurnEventPayload[] = []
  for (;;) {
    const next = await gen.next()
    if (next.done === true) return { events, reply: next.value }
    events.push(next.value)
  }
}

describe('streamReply', () => {
  it('sends the first piece at once and marks it as a restart', async () => {
    const { events } = await drain(chunks(content('Hi'), done), { times: [0] })
    expect(events).toEqual([{ type: 'answer.delta', text: 'Hi', reset: true }])
  })

  it('joins pieces that arrive inside one interval and flushes the rest at the end', async () => {
    const source = chunks(content('a'), content('b'), content('c'), content('d'), done)
    const { events, reply } = await drain(source, { times: [0, 10, 20, 70] })
    expect(events).toEqual([
      { type: 'answer.delta', text: 'a', reset: true },
      { type: 'answer.delta', text: 'bcd' },
    ])
    expect(reply.content).toBe('abcd')
  })

  it('sends nothing for thinking, tool calls or text a filter hides', async () => {
    const call = { id: 'c1', name: 't', arguments: {} }
    const source = chunks(
      { type: 'thinking', delta: 'hmm' },
      content('<think>x</think>'),
      { type: 'toolCalls', calls: [call] },
      done,
    )
    const { events, reply } = await drain(source, { times: [] })
    expect(events).toEqual([])
    expect(reply).toMatchObject({ thinking: 'hmm', toolCalls: [call] })
    expect(reply.stats?.promptTokens).toBe(1)
  })

  it('stops with cancelled when aborted', async () => {
    const controller = new AbortController()
    async function* source(): AsyncGenerator<ProviderChunk> {
      await Promise.resolve()
      yield content('a')
      controller.abort()
      yield content('b')
    }
    await expect(drain(source(), { times: [0], signal: controller.signal })).rejects.toMatchObject({
      code: 'cancelled',
    })
  })
})
