import { createFixedClock, createMemoryTraceSink, type TurnEvent } from '@sirus/contracts'
import { describe, expect, it } from 'vitest'
import { createEventFeed } from './feed.js'
import { pumpTurn, type PumpJob } from './pump.js'

const base = { turnId: 't1', ts: '2026-12-09T10:00:00.000Z' }
const DIFF = '--- a/n.md\n+++ b/n.md\n+private note text'

const card: TurnEvent = {
  ...base,
  seq: 0,
  type: 'approval.request',
  request: {
    id: 'a1',
    title: 'Edit a note?',
    summary: 's',
    items: [{ id: 'i1', label: 'update_note', risk: 'medium', diff: DIFF }],
  },
}

function jobFor(saved: TurnEvent[], live: TurnEvent[]) {
  const trace = createMemoryTraceSink()
  const job = {
    assembly: { trace, clock: createFixedClock(0) },
    store: {
      appendEvents: (_id: string, events: readonly TurnEvent[]) => {
        saved.push(...events)
        return Promise.resolve()
      },
      read: () => Promise.resolve({ title: 'x' }),
      update: () => Promise.resolve(),
      commitTurn: () => Promise.resolve(),
    },
    sessionId: 's1',
    input: { turnId: 't1', text: 'hi' },
    deps: {},
    run: async function* () {
      await Promise.resolve()
      yield card
    },
    skill: 'chat',
    priorHistory: [],
    firstTurn: false,
    historyMaxChars: 10_000,
    pinNonce: undefined,
    afterCommit: () => Promise.resolve(),
    feed: createEventFeed<TurnEvent>(),
    publish: (event: TurnEvent) => live.push(event),
    release: () => undefined,
  }
  return { job: job as unknown as PumpJob, trace }
}

describe('pumpTurn and approval diffs', () => {
  it('shows the diff to subscribers but keeps it out of the session log and the trace', async () => {
    const saved: TurnEvent[] = []
    const live: TurnEvent[] = []
    const { job, trace } = jobFor(saved, live)
    await pumpTurn(job)
    expect(JSON.stringify(live)).toContain('private note text')
    expect(JSON.stringify(saved)).not.toContain('private note text')
    expect(trace.records().some((record) => record.kind === 'event')).toBe(true)
    expect(JSON.stringify(trace.records())).not.toContain('private note text')
    expect(saved[0]).toMatchObject({ type: 'approval.request', request: { title: 'Edit a note?' } })
  })
})
