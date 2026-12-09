import { readdir } from 'node:fs/promises'
import { join } from 'node:path'
import type { TraceRecord } from '@sirus/contracts'
import { readTrace } from './reader.js'

export interface TraceSummary {
  readonly turnId: string
  readonly path: string
  /** ISO timestamp of the first record. */
  readonly start: string
  /** ISO timestamp of the last record. */
  readonly end: string
  readonly recordCount: number
  /** The last `turn.state` seen, when the trace has one. */
  readonly finalState: string | undefined
}

export interface ListTracesOptions {
  /** Only traces that started at or after this time (epoch ms). */
  readonly since?: number
  /** Keep only this many, newest first. */
  readonly limit?: number
}

const DATE_DIR = /^\d{4}-\d{2}-\d{2}$/

function lastTurnState(records: readonly TraceRecord[]): string | undefined {
  const states = records.flatMap((record) => {
    const { type, state } = record.data
    return record.kind === 'event' && type === 'turn.state' && typeof state === 'string'
      ? [state]
      : []
  })
  return states.at(-1)
}

/** Summarise one trace's records, or undefined for an empty trace. */
export function summarizeTrace(
  path: string,
  records: readonly TraceRecord[],
): TraceSummary | undefined {
  const first = records[0]
  const last = records.at(-1)
  if (first === undefined || last === undefined) return undefined
  return {
    turnId: first.turnId,
    path,
    start: first.ts,
    end: last.ts,
    recordCount: records.length,
    finalState: lastTurnState(records),
  }
}

async function entries(dir: string): Promise<readonly string[]> {
  try {
    return await readdir(dir)
  } catch {
    return []
  }
}

async function summarizeFile(path: string): Promise<TraceSummary | undefined> {
  const { records } = await readTrace(path)
  return summarizeTrace(path, records)
}

/** Summaries of saved traces under `dir`, newest first. A missing `dir` yields none. */
export async function listTraces(
  dir: string,
  options: ListTracesOptions = {},
): Promise<readonly TraceSummary[]> {
  const sinceDay =
    options.since === undefined ? '' : new Date(options.since).toISOString().slice(0, 10)
  const days = (await entries(dir)).filter((name) => DATE_DIR.test(name) && name >= sinceDay)
  const paths = (
    await Promise.all(
      days.map(async (day) =>
        (await entries(join(dir, day)))
          .filter((name) => name.endsWith('.jsonl'))
          .map((name) => join(dir, day, name)),
      ),
    )
  ).flat()
  const summaries = (await Promise.all(paths.map(summarizeFile))).flatMap((s) =>
    s === undefined ? [] : [s],
  )
  const since = options.since
  const recent = summaries
    .filter((s) => since === undefined || Date.parse(s.start) >= since)
    .sort((a, b) => b.start.localeCompare(a.start) || a.turnId.localeCompare(b.turnId))
  return options.limit === undefined ? recent : recent.slice(0, Math.max(0, options.limit))
}
