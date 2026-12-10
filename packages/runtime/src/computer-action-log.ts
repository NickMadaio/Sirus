import type { TurnEvent } from '@sirus/contracts'

/** One computer tool call and how it ended. */
export interface ActionRecord {
  readonly name: string
  readonly ok: boolean
  readonly error: string | undefined
}

/** The calls that change something in an app. Opening an app or looking is not the change asked for. */
const ACTING: ReadonlySet<string> = new Set([
  'computer_click',
  'computer_type',
  'computer_key',
  'computer_scroll',
  'computer_paste',
])

const MAX_ERROR_CHARS = 240

const clip = (text: string): string =>
  text.length > MAX_ERROR_CHARS ? `${text.slice(0, MAX_ERROR_CHARS)}…` : text

export interface LoggedEvents {
  readonly events: AsyncIterable<TurnEvent>
  /** What was called, in order, as far as the events have been read. */
  records(): readonly ActionRecord[]
}

/** Passes a turn's events on unchanged while noting every tool call and its outcome. */
export function logged(source: AsyncIterable<TurnEvent>): LoggedEvents {
  let names: ReadonlyMap<string, string> = new Map()
  let records: readonly ActionRecord[] = []
  async function* events(): AsyncGenerator<TurnEvent> {
    for await (const event of source) {
      if (event.type === 'tool.call') names = new Map([...names, [event.callId, event.name]])
      if (event.type === 'tool.result') {
        const ok = event.status === 'ok'
        const why = event.error?.message ?? event.summary
        records = [
          ...records,
          { name: names.get(event.callId) ?? 'a tool', ok, error: ok ? undefined : clip(why) },
        ]
      }
      yield event
    }
  }
  return { events: events(), records: () => records }
}

const line = (record: ActionRecord, index: number): string =>
  `${String(index + 1)}. ${record.name}: ${record.ok ? 'ok' : `error: ${record.error ?? 'failed'}`}`

export interface ComputerReport {
  /** False when nothing at all worked, so the hand-off counts as failed. */
  readonly ok: boolean
  readonly text: string
}

const NOTHING = 'Nothing was changed.'

/**
 * What `use_computer` tells the parent: the factual log of tool calls, and the sub-agent's own
 * words only where the log can back them. If no acting call succeeded the report leads with
 * "Nothing was changed", whatever the sub-agent claimed.
 */
export function report(summary: string, records: readonly ActionRecord[]): ComputerReport {
  const log = `Action log:\n${records.map(line).join('\n')}`
  const acted = records.some((record) => record.ok && ACTING.has(record.name))
  if (acted) return { ok: true, text: `${log}\n\nSub-agent report: ${summary}` }
  const looked = records.some((record) => record.ok)
  const head = `${NOTHING} No click, typing or other action succeeded, so do not tell the user it was done.`
  if (records.length === 0) {
    return { ok: false, text: `${head} The sub-agent made no computer tool call.` }
  }
  if (!looked) return { ok: false, text: `${head}\n${log}` }
  const seen = `What the sub-agent saw (reading only, not a change): ${summary}`
  return { ok: !records.some((record) => !record.ok), text: `${head}\n${log}\n\n${seen}` }
}
