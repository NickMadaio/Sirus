import { z } from 'zod'
import { IdSchema, IsoTimestampSchema, JsonObjectSchema, type Contract } from './primitives.js'

/** What a trace line records. `event` mirrors a TurnEvent into the trace. */
export const TRACE_KINDS = [
  'turn',
  'event',
  'model.request',
  'model.response',
  'tool.call',
  'tool.result',
  'repair',
  'validation',
  'policy',
  'guard',
  'escalation',
  'probe',
  'error',
] as const

export const TraceKindSchema = z.enum(TRACE_KINDS)

export type TraceKind = z.infer<typeof TraceKindSchema>

/** One JSONL line of a turn's trace. `data` is per kind and must be JSON-serialisable. */
export const TraceRecordSchema = z.strictObject({
  ts: IsoTimestampSchema,
  turnId: IdSchema,
  kind: TraceKindSchema,
  data: JsonObjectSchema,
})

export type TraceRecord = Contract<typeof TraceRecordSchema>

/**
 * Where trace records go. `write` must never throw or block the loop;
 * `flush` resolves once everything written so far is durable.
 */
export interface TraceSink {
  write(record: TraceRecord): void
  flush(): Promise<void>
}

export const nullTraceSink: TraceSink = Object.freeze({
  write: () => undefined,
  flush: () => Promise.resolve(),
})

export interface MemoryTraceSink extends TraceSink {
  /** A snapshot of every record written so far. */
  records(): readonly TraceRecord[]
}

/** An in-memory sink for tests. */
export function createMemoryTraceSink(): MemoryTraceSink {
  let records: readonly TraceRecord[] = Object.freeze([])
  return {
    write: (record) => {
      records = Object.freeze([...records, record])
    },
    flush: () => Promise.resolve(),
    records: () => records,
  }
}
