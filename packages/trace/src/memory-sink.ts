import type { TraceRecord, TraceSink } from '@sirus/contracts'
import { DEFAULT_REDACTION_RULES, redact, type RedactionRules } from './redact.js'

export interface MemoryTraceSink extends TraceSink {
  /** A frozen snapshot of every record written so far, in write order. */
  records(): readonly TraceRecord[]
}

/** An in-memory sink for tests in other packages. Redacts like the file sink does. */
export function createRedactingMemorySink(
  rules: RedactionRules = DEFAULT_REDACTION_RULES,
): MemoryTraceSink {
  let records: readonly TraceRecord[] = Object.freeze([])
  return {
    write: (record) => {
      records = Object.freeze([...records, redact(record, rules)])
    },
    flush: () => Promise.resolve(),
    records: () => records,
  }
}
