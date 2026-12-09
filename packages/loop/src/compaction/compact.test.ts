import { describe, expect, it, vi } from 'vitest'
import type { ChatMessage } from '@sirus/contracts'
import { parseBreadcrumb } from './breadcrumb.js'
import {
  compactHistory,
  DEFAULT_COMPACTION,
  type CompactHooks,
  type CompactInput,
} from './compact.js'
import { chat, exchange } from './fixtures.testing.js'
import { charsPerTokenEstimator } from './tokens.js'

const estimate = charsPerTokenEstimator(4)
const BIG = Array.from({ length: 30 }, (_, i) => `row ${String(i)} ${'x'.repeat(40)}`).join('\n')

const pending: readonly ChatMessage[] = [{ role: 'user', content: 'the new question' }]

function input(history: readonly ChatMessage[], extra: Partial<CompactInput> = {}): CompactInput {
  return {
    sessionId: 'sess_1',
    history,
    lastTurn: history.filter((m) => m.role === 'user').length,
    pending,
    pinnedTokens: 100,
    numCtx: 1000,
    estimate,
    ...extra,
  }
}

const summarizer = (text = 'SUMMARY'): CompactHooks['summarize'] =>
  vi.fn(() => Promise.resolve(text))

function orphans(messages: readonly ChatMessage[]): readonly string[] {
  const seen = new Set<string>()
  return messages.flatMap((message) => {
    if (message.role === 'assistant') {
      for (const call of message.toolCalls ?? []) seen.add(call.id)
      return []
    }
    return message.role === 'tool' && !seen.has(message.toolCallId) ? [message.toolCallId] : []
  })
}

describe('compactHistory: when it does nothing', () => {
  it('leaves a chat under the threshold alone and calls no hook', async () => {
    const summarize = summarizer()
    const flush = vi.fn(() => Promise.resolve())
    const result = await compactHistory(input(chat(3)), { summarize, flush })
    expect(result.history).toEqual(chat(3))
    expect(result.report).toBeUndefined()
    expect(summarize).not.toHaveBeenCalled()
    expect(flush).not.toHaveBeenCalled()
  })

  it('does not fold when there are not more turns than are kept whole', async () => {
    const summarize = summarizer()
    const history = chat(DEFAULT_COMPACTION.keepTurns, 1, { tool: BIG })
    const result = await compactHistory(input(history, { numCtx: 300 }), { summarize })
    expect(summarize).not.toHaveBeenCalled()
    expect(result.history.at(-1)).toEqual(history.at(-1))
  })
})

describe('compactHistory: condensing first', () => {
  it('stops after condensing old tool output when that is enough', async () => {
    const summarize = summarizer()
    const history = chat(8, 1, { tool: BIG })
    const result = await compactHistory(input(history, { numCtx: 1800 }), { summarize })
    expect(summarize).not.toHaveBeenCalled()
    expect(result.report).toMatchObject({ condensedToolOutputs: 6 })
    expect(result.report?.turnsFrom).toBeUndefined()
    expect(result.history).toHaveLength(history.length)
    expect(result.report?.tokensAfter).toBeLessThan(result.report?.tokensBefore ?? 0)
  })
})

describe('compactHistory: summarizing', () => {
  const history = chat(20)

  it('keeps the first message and the last turns whole, with one breadcrumb between', async () => {
    const summarize = summarizer('We chose plan B.')
    const result = await compactHistory(input(history, { numCtx: 500 }), { summarize })
    const keep = DEFAULT_COMPACTION.keepTurns
    expect(result.history[0]).toEqual(history[0])
    expect(result.history.slice(2)).toEqual(history.slice(-keep * 2))
    const crumb = result.history[1]
    expect(crumb && parseBreadcrumb(crumb)).toMatchObject({
      sessionId: 'sess_1',
      from: 1,
      to: 14,
      summary: 'We chose plan B.',
    })
    expect(result.report).toMatchObject({ turnsFrom: 1, turnsTo: 14, numCtx: 500 })
    expect(result.report?.tokensAfter).toBeLessThan(result.report?.tokensBefore ?? 0)
  })

  it('flushes before it summarizes, and records the archive afterwards', async () => {
    const order: string[] = []
    const hooks: CompactHooks = {
      flush: () => Promise.resolve(void order.push('flush')),
      summarize: () => Promise.resolve((order.push('summarize'), 'S')),
      archived: () => Promise.resolve(void order.push('archived')),
    }
    await compactHistory(input(history, { numCtx: 500 }), hooks)
    expect(order).toEqual(['flush', 'summarize', 'archived'])
  })

  it('hands the middle, and only the middle, to the summarizer', async () => {
    const summarize = vi.fn<CompactHooks['summarize']>(() => Promise.resolve('S'))
    await compactHistory(input(history, { numCtx: 500 }), { summarize })
    const middle = summarize.mock.calls[0]?.[0] ?? []
    expect(middle[0]).toEqual({ role: 'assistant', content: 'answer 1' })
    expect(middle.at(-1)).toEqual({ role: 'assistant', content: 'answer 14' })
    expect(summarize.mock.calls[0]?.[1].maxTokens).toBe(DEFAULT_COMPACTION.maxSummaryTokens)
  })

  it('folds an earlier breadcrumb into the next one instead of piling them up', async () => {
    const first = await compactHistory(input(history, { numCtx: 500 }), {
      summarize: summarizer('FIRST'),
    })
    const grown = [...first.history, ...chat(10, 21)]
    const summarize = vi.fn<CompactHooks['summarize']>(() => Promise.resolve('SECOND'))
    const second = await compactHistory(input(grown, { numCtx: 500, lastTurn: 30 }), { summarize })
    const crumbs = second.history.flatMap((m) => parseBreadcrumb(m) ?? [])
    expect(crumbs).toHaveLength(1)
    expect(crumbs[0]).toMatchObject({ from: 1, to: 24, summary: 'SECOND' })
    const sent = (summarize.mock.calls[0]?.[0] ?? []).map((m) => m.content).join('\n')
    expect(sent).toContain('FIRST')
    expect(second.history[0]).toEqual(history[0])
    expect(second.history.slice(2)).toEqual(grown.slice(-DEFAULT_COMPACTION.keepTurns * 2))
  })

  it('never separates a tool call from its result', async () => {
    const withTools = chat(20, 1, { tool: 'ok' })
    const result = await compactHistory(input(withTools, { numCtx: 800 }), {
      summarize: summarizer(),
    })
    expect(result.report?.turnsTo).toBe(14)
    expect(orphans(result.history)).toEqual([])
  })

  it('caps a long summary', async () => {
    const long = 'word '.repeat(2000)
    const result = await compactHistory(
      input(history, { numCtx: 500, config: { ...DEFAULT_COMPACTION, maxSummaryTokens: 50 } }),
      { summarize: summarizer(long) },
    )
    const crumb = result.history[1]
    expect((crumb && parseBreadcrumb(crumb)?.summary.length) ?? 0).toBeLessThanOrEqual(50 * 4 + 3)
  })

  it('summarizes in chunks, carrying the summary so far into the next chunk', async () => {
    const calls: (readonly ChatMessage[])[] = []
    const summarize: CompactHooks['summarize'] = (messages) => {
      calls.push(messages)
      return Promise.resolve(`PART${String(calls.length)}`)
    }
    const config = { ...DEFAULT_COMPACTION, chunkTokens: 60 }
    const result = await compactHistory(input(history, { numCtx: 500, config }), { summarize })
    expect(calls.length).toBeGreaterThan(1)
    expect(calls[1]?.[0]?.content).toContain('PART1')
    const crumb = result.history[1]
    expect(crumb && parseBreadcrumb(crumb)?.summary).toBe(`PART${String(calls.length)}`)
  })

  it('goes on when the flush or the archive note fails', async () => {
    const hooks: CompactHooks = {
      flush: () => Promise.reject(new Error('brain is read-only')),
      summarize: summarizer(),
      archived: () => Promise.reject(new Error('disk full')),
    }
    const result = await compactHistory(input(history, { numCtx: 500 }), hooks)
    expect(result.report?.turnsTo).toBe(14)
  })
})

describe('compactHistory: when summarizing fails', () => {
  const history = chat(20)

  it.each([
    ['throws', (): Promise<string> => Promise.reject(new Error('model gone'))],
    ['returns nothing', (): Promise<string> => Promise.resolve('   ')],
    ['returns more than it was given', (): Promise<string> => Promise.resolve('z'.repeat(40_000))],
  ])('keeps the history as it was when the summarizer %s', async (_label, summarize) => {
    const config = { ...DEFAULT_COMPACTION, maxSummaryTokens: 100_000 }
    const result = await compactHistory(input(history, { numCtx: 500, config }), { summarize })
    expect(result.history).toEqual(history)
    expect(result.report).toBeUndefined()
  })
})

describe('compactHistory: calibration', () => {
  it('uses the runtime-reported prompt size to decide', async () => {
    const summarize = summarizer()
    const small = Array.from({ length: 8 }, (_, i) =>
      exchange(i + 1, { answer: 'a'.repeat(400) }),
    ).flat()
    const quiet = await compactHistory(input(small, { numCtx: 2000 }), { summarize })
    expect(quiet.report).toBeUndefined()
    const lastPrompt = { tokens: 1500, messageCount: small.length }
    const loud = await compactHistory(input(small, { numCtx: 2000, lastPrompt }), { summarize })
    expect(loud.report?.turnsTo).toBe(2)
  })
})
