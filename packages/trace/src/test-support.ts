import { createEventSequencer, createFixedClock, type TraceRecord } from '@sirus/contracts'
import type { TurnEventPayload } from '@sirus/contracts'

const BASE_MS = Date.parse('2026-03-05T10:00:00.000Z')

export const startedPayload: TurnEventPayload = {
  type: 'turn.started',
  mode: 'chat',
  model: { provider: 'ollama', name: 'example:9b' },
  text: 'hi',
}
export const finalPayload: TurnEventPayload = {
  type: 'final',
  result: {
    summary: 'Hello.',
    artifactIds: [],
    sources: [],
    assumptions: [],
    couldNotDo: [],
    ending: 'answered',
    stats: { steps: 1, toolCalls: 0, repairs: 0, promptTokens: 1, evalTokens: 1, durationMs: 1 },
  },
}
export const donePayload: TurnEventPayload = { type: 'turn.state', state: 'done' }

/** A full, valid turn as `event` trace records (seq 0..2). */
export function turnRecords(turnId: string, baseMs = BASE_MS): readonly TraceRecord[] {
  const stamp = createEventSequencer({ turnId, clock: createFixedClock(baseMs, 1000) })
  return [startedPayload, finalPayload, donePayload].map((payload) => {
    const event = stamp(payload)
    return { ts: event.ts, turnId, kind: 'event', data: { ...event } }
  })
}

export function record(
  turnId: string,
  data: Record<string, unknown> = {},
  ms = BASE_MS,
): TraceRecord {
  return { ts: new Date(ms).toISOString(), turnId, kind: 'tool.call', data }
}
