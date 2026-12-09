import { readFile } from 'node:fs/promises'
import { TraceRecordSchema, toSirusError, type TraceRecord } from '@sirus/contracts'

export interface MalformedLine {
  /** 1-based line number in the file. */
  readonly line: number
  readonly reason: string
}

export interface TraceReadResult {
  readonly records: readonly TraceRecord[]
  readonly malformed: readonly MalformedLine[]
}

type LineOutcome =
  | { readonly ok: true; readonly record: TraceRecord }
  | { readonly ok: false; readonly reason: string }

function parseLine(text: string): LineOutcome {
  let json: unknown
  try {
    json = JSON.parse(text)
  } catch {
    return { ok: false, reason: 'not valid JSON' }
  }
  const parsed = TraceRecordSchema.safeParse(json)
  if (parsed.success) return { ok: true, record: parsed.data }
  const issue = parsed.error.issues[0]
  const where = issue?.path.join('.') ?? ''
  return { ok: false, reason: `${where === '' ? 'record' : where}: ${issue?.message ?? 'invalid'}` }
}

/** Parse trace text. Malformed lines are skipped and reported, never thrown. */
export function parseTrace(text: string): TraceReadResult {
  const outcomes = text
    .split('\n')
    .map((raw, index) => ({ raw, line: index + 1 }))
    .filter(({ raw }) => raw.trim() !== '')
    .map(({ raw, line }) => ({ line, outcome: parseLine(raw) }))
  return {
    records: outcomes.flatMap(({ outcome }) => (outcome.ok ? [outcome.record] : [])),
    malformed: outcomes.flatMap(({ line, outcome }) =>
      outcome.ok ? [] : [{ line, reason: outcome.reason }],
    ),
  }
}

/** Read and validate one trace file. */
export async function readTrace(path: string): Promise<TraceReadResult> {
  let text: string
  try {
    text = await readFile(path, 'utf8')
  } catch (error) {
    throw toSirusError(error)
  }
  return parseTrace(text)
}
