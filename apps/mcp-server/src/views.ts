import { toSirusError, type AskRequest, type TurnEvent } from '@sirus/contracts'
import type { CallToolResult } from '@modelcontextprotocol/server'
import { tagItems } from './floors.js'
import type { TaskSnapshot } from './task-engine.js'

export const DEFAULT_LINES = 10

const INTERRUPTED_NOTE =
  'SIRUS stopped while this turn was running, so it did not finish. Start a new task, or read ' +
  'what it did with sirus_get_session.'

/** The card or question a task waits on, with how to answer it. */
export function pendingView(pending: AskRequest, floors: readonly string[]): object {
  if (pending.kind === 'question') {
    const { question } = pending
    return {
      kind: 'question',
      askId: question.id,
      prompt: question.prompt,
      ...(question.choices === undefined ? {} : { choices: question.choices }),
      freeText: question.freeText ?? false,
      howToAnswer: 'Call sirus_answer with this askId and a choice id or text.',
    }
  }
  const { request } = pending
  const items = tagItems(request, floors)
  return {
    kind: 'approval',
    askId: request.id,
    title: request.title,
    summary: request.summary,
    items,
    ...(request.options === undefined ? {} : { scopes: request.options }),
    floorItems: items.filter((item) => item.floors.length > 0).map((item) => item.id),
    howToAnswer:
      'Show this to the user, then call sirus_answer with this askId and either ' +
      'decision approve_all or deny_all, or itemIds listing exactly the items they approved ' +
      '(or their own words as text). Items not named are denied.',
  }
}

/** What `sirus_task_status` and the other task tools tell the caller. */
export function taskView(
  snapshot: TaskSnapshot,
  floors: readonly string[],
  maxLines: number = DEFAULT_LINES,
): object {
  const { entry, state, pending } = snapshot
  const { record } = entry
  return {
    taskId: record.taskId,
    state,
    sessionId: entry.sessionId,
    turnId: record.turnId,
    statusMessage: record.statusMessage ?? null,
    ...(record.progress === undefined ? {} : { progress: record.progress }),
    lineTotal: entry.lineTotal,
    lines: maxLines === 0 ? [] : entry.lines.slice(-maxLines),
    ...(pending === undefined ? {} : { pending: pendingView(pending, floors) }),
    ...(record.result === undefined ? {} : { result: record.result }),
    ...(record.error === undefined ? {} : { error: record.error }),
    ...(state === 'interrupted' ? { note: INTERRUPTED_NOTE } : {}),
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  }
}

export const jsonText = (value: unknown): string => JSON.stringify(value, null, 2)

export function okResult(value: unknown): CallToolResult {
  return { content: [{ type: 'text', text: jsonText(value) }] }
}

export function errorResult(error: unknown): CallToolResult {
  return { isError: true, content: [{ type: 'text', text: toSirusError(error).message }] }
}

export interface EventPage {
  readonly events: readonly TurnEvent[]
  readonly nextSeq: number
  readonly total: number
  readonly truncated: boolean
}

export const MAX_PAGE_EVENTS = 100
export const MAX_PAGE_BYTES = 60_000

/**
 * A slice of a session's event log from position `since`, capped by count and by size. At
 * least one event comes back when any remain, so a client always moves forward.
 */
export function pageEvents(events: readonly TurnEvent[], since: number): EventPage {
  const page: TurnEvent[] = []
  let bytes = 0
  for (const event of events.slice(since, since + MAX_PAGE_EVENTS)) {
    const size = JSON.stringify(event).length
    if (page.length > 0 && bytes + size > MAX_PAGE_BYTES) break
    page.push(event)
    bytes += size
  }
  const nextSeq = since + page.length
  return { events: page, nextSeq, total: events.length, truncated: nextSeq < events.length }
}
