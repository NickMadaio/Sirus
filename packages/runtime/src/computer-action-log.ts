import type { TurnEvent } from '@sirus/contracts'
import { changesApps } from '@sirus/computer'

/** One computer tool call and how it ended. */
export interface ActionRecord {
  readonly name: string
  readonly ok: boolean
  readonly error: string | undefined
}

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
  /** False when the request was not carried out, so the hand-off counts as failed. */
  readonly ok: boolean
  readonly text: string
}

const NOTHING = 'Nothing was changed.'

const CHANGE_WORDS =
  /\b(change|set|turn|toggle|enable|disable|switch|click|press|type|enter|select|choose|pick|open|launch|quit|close|play|pause|mute|send|delete|remove|move|rename|create|add|update|go (?:to|into)|fill|scroll|drag|paste|save|install)\b/i
const LOOK_WORDS =
  /^\W*(?:please\s+)?(?:look|read|check|see|show|tell|what|which|who|how|where|find|list|describe|is|are)\b/i

/** Whether the hand-off only asked to look: it opens with a look word and asks for no change. */
export function isReadOnlyRequest(request: string): boolean {
  return LOOK_WORDS.test(request) && !CHANGE_WORDS.test(request)
}

const failures = (records: readonly ActionRecord[]): string => {
  const failed = records.filter((record) => !record.ok).length
  if (failed === 0) return ''
  return `${String(failed)} ${failed === 1 ? 'action' : 'actions'} failed.`
}

/**
 * What `use_computer` tells the parent: the factual log of tool calls, and the sub-agent's own
 * words only where the log can back them. If no call that changes something succeeded, the
 * report leads with "Nothing was changed" and never passes the sub-agent's claim on. Such a
 * hand-off fails, unless the request was only to look and looking worked.
 */
export function report(
  summary: string,
  request: string,
  records: readonly ActionRecord[],
): ComputerReport {
  const log = `Action log:\n${records.map(line).join('\n')}`
  const failed = failures(records)
  if (records.some((record) => record.ok && changesApps(record.name))) {
    return {
      ok: true,
      text: `${failed === '' ? '' : `${failed}\n`}${log}\n\nSub-agent report: ${summary}`,
    }
  }
  const head = [
    NOTHING,
    failed,
    'No click, typing or other action succeeded, so do not tell the user it was done.',
  ]
    .filter((part) => part !== '')
    .join(' ')
  if (records.length === 0) {
    return { ok: false, text: `${head} The sub-agent made no computer tool call.` }
  }
  const looked = records.some((record) => record.ok)
  if (looked && isReadOnlyRequest(request)) {
    const seen = `What the sub-agent saw (reading only, not a change): ${summary}`
    return { ok: true, text: `${head}\n${log}\n\n${seen}` }
  }
  return { ok: false, text: `${head}\n${log}` }
}
