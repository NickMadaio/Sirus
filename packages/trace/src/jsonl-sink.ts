import { mkdirSync, createWriteStream, type WriteStream } from 'node:fs'
import { join } from 'node:path'
import {
  SirusError,
  toIsoTimestamp,
  toSirusError,
  type Clock,
  type TraceRecord,
  type TraceSink,
} from '@sirus/contracts'
import { DEFAULT_REDACTION_RULES, redact, type RedactionRules } from './redact.js'

/** Default cap on one turn's file: 5 MiB. */
export const DEFAULT_MAX_TRACE_BYTES = 5 * 1024 * 1024

export interface JsonlTraceSinkOptions {
  /** Root directory. Files go to `<dir>/<YYYY-MM-DD>/<turnId>.jsonl`. */
  readonly dir: string
  readonly clock: Clock
  /** Per-turn file cap. Past it, one marker record is written and later records are dropped. */
  readonly maxBytes?: number
  readonly rules?: RedactionRules
}

export interface JsonlTraceSink extends TraceSink {
  /** Flush, then close every open file. Further writes reopen the turn's file. */
  close(): Promise<void>
}

interface TurnFile {
  readonly path: string
  readonly stream: WriteStream
  bytes: number
  truncated: boolean
}

function markerFor(record: TraceRecord, maxBytes: number): TraceRecord {
  return {
    ts: record.ts,
    turnId: record.turnId,
    kind: 'turn',
    data: { marker: 'trace.truncated', maxBytes },
  }
}

/** Writes one JSONL file per turn. `write` is synchronous and never throws. */
export function createJsonlTraceSink(options: JsonlTraceSinkOptions): JsonlTraceSink {
  const { dir, clock } = options
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_TRACE_BYTES
  const rules = options.rules ?? DEFAULT_REDACTION_RULES
  const files = new Map<string, TurnFile>()
  let failures: readonly unknown[] = []

  const fail = (error: unknown): void => {
    failures = [...failures, error]
  }

  function raiseFailures(): void {
    const pending = failures
    failures = []
    if (pending.length === 0) return
    throw new SirusError('internal', `Trace write failed: ${toSirusError(pending[0]).message}`, {
      cause: pending[0],
      details: { failures: pending.length },
    })
  }

  function open(turnId: string): TurnFile {
    const folder = join(dir, toIsoTimestamp(clock.now()).slice(0, 10))
    mkdirSync(folder, { recursive: true })
    const path = join(folder, `${turnId}.jsonl`)
    const stream = createWriteStream(path, { flags: 'a' })
    stream.on('error', fail)
    const file: TurnFile = { path, stream, bytes: 0, truncated: false }
    files.set(turnId, file)
    return file
  }

  function append(file: TurnFile, line: string): void {
    file.bytes += Buffer.byteLength(line)
    file.stream.write(line)
  }

  function writeRecord(record: TraceRecord): void {
    const file = files.get(record.turnId) ?? open(record.turnId)
    if (file.truncated) return
    const line = `${JSON.stringify(redact(record, rules))}\n`
    if (file.bytes + Buffer.byteLength(line) > maxBytes) {
      file.truncated = true
      append(file, `${JSON.stringify(markerFor(record, maxBytes))}\n`)
      return
    }
    append(file, line)
  }

  function settle(file: TurnFile): Promise<void> {
    if (file.stream.destroyed) return Promise.resolve()
    return new Promise((resolve) =>
      file.stream.write('', () => {
        resolve()
      }),
    )
  }

  async function flush(): Promise<void> {
    await Promise.all([...files.values()].map(settle))
    raiseFailures()
  }

  async function close(): Promise<void> {
    const opened = [...files.values()]
    files.clear()
    await Promise.all(
      opened.map(
        (file) =>
          new Promise<void>((resolve) => {
            if (file.stream.destroyed) resolve()
            else
              file.stream.end(() => {
                resolve()
              })
          }),
      ),
    )
    raiseFailures()
  }

  return {
    write: (record) => {
      try {
        writeRecord(record)
      } catch (error) {
        fail(error)
      }
    },
    flush,
    close,
  }
}
