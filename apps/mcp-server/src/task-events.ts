import type { TurnEvent } from '@sirus/contracts'
import { compactionNote, isTerminalTurnState, withoutDiffs } from '@sirus/contracts'
import { MAX_LINES, type TaskEntry, type TaskRecord } from './task-types.js'

/** One line of narration for an event, or nothing when it adds nothing for a poller. */
export function lineFor(event: TurnEvent): string | undefined {
  switch (event.type) {
    case 'progress.note':
      return event.text
    case 'context.compacted':
      return compactionNote(event)
    case 'plan.proposed':
      return `plan: ${String(event.plan.steps.length)} steps`
    case 'step.started':
      return `step: ${event.title}`
    case 'step.finished':
      return `step ${event.status}${event.summary === undefined ? '' : `: ${event.summary}`}`
    case 'tool.call':
      return `tool: ${event.label}`
    case 'tool.result':
      return event.status === 'ok' ? undefined : `tool ${event.status}: ${event.summary}`
    case 'approval.request':
      return `approval needed: ${event.request.title}`
    case 'question':
      return `question: ${event.question.prompt}`
    case 'subtask.started':
      return `subtask: ${event.title}`
    case 'subtask.finished':
      return `subtask ${event.state}: ${event.summary}`
    case 'artifact':
      return `artifact: ${event.artifact.title}`
    case 'error':
      return `error: ${event.error.message}`
    default:
      return undefined
  }
}

const withLine = (entry: TaskEntry, line: string | undefined): TaskEntry =>
  line === undefined
    ? entry
    : {
        ...entry,
        lines: [...entry.lines, line].slice(-MAX_LINES),
        lineTotal: entry.lineTotal + 1,
        record: { ...entry.record, statusMessage: line },
      }

const progressOf = (event: TurnEvent): TaskEntry['record']['progress'] => {
  if (event.type !== 'plan.proposed' && event.type !== 'plan.updated') return undefined
  const total = event.plan.steps.length
  const done = event.plan.steps.filter((step) => step.status === 'done').length
  return { done, total }
}

function withoutPending(record: TaskRecord): TaskRecord {
  return Object.fromEntries(
    Object.entries(record).filter(([key]) => key !== 'pending'),
  ) as TaskRecord
}

function withState(entry: TaskEntry, event: TurnEvent): TaskEntry {
  const record = entry.record
  switch (event.type) {
    case 'approval.request':
      return {
        ...entry,
        record: {
          ...record,
          state: 'waiting_approval',
          pending: { kind: 'approval', request: withoutDiffs(event.request) },
        },
      }
    case 'question':
      return {
        ...entry,
        record: {
          ...record,
          state: 'waiting_input',
          pending: { kind: 'question', question: event.question },
        },
      }
    case 'approval.verdict':
    case 'question.answered':
      return { ...entry, record: { ...withoutPending(record), state: 'working' } }
    case 'final':
      return { ...entry, record: { ...record, result: event.result } }
    case 'error':
      return { ...entry, record: { ...record, error: event.error } }
    default:
      return entry
  }
}

function settle(entry: TaskEntry, event: Extract<TurnEvent, { type: 'turn.state' }>): TaskEntry {
  const record = withoutPending(entry.record)
  if (!isTerminalTurnState(event.state)) {
    const waiting = event.state === 'waiting_approval' || event.state === 'waiting_input'
    return waiting ? entry : { ...entry, record: { ...entry.record, state: event.state } }
  }
  if (event.state === 'done' && record.result === undefined) {
    const error = {
      code: 'internal' as const,
      message: 'The turn ended without a result.',
      retryable: false,
    }
    return { ...entry, record: { ...record, state: 'failed', error } }
  }
  if (event.state === 'failed' && record.error === undefined) {
    const error = {
      code: 'internal' as const,
      message: event.reason ?? 'The turn failed.',
      retryable: false,
    }
    return { ...entry, record: { ...record, state: 'failed', error } }
  }
  return { ...entry, record: { ...record, state: event.state } }
}

/** Fold one turn event into the task's saved state. Pure: returns a new entry. */
export function applyEvent(entry: TaskEntry, event: TurnEvent, now: string): TaskEntry {
  const staged = withState(entry, event)
  const progress = progressOf(event)
  const stamped: TaskEntry = {
    ...staged,
    record: {
      ...staged.record,
      lastSeq: event.seq,
      updatedAt: now,
      ...(progress === undefined ? {} : { progress }),
    },
  }
  const lined = withLine(stamped, lineFor(event))
  return event.type === 'turn.state' ? settle(lined, event) : lined
}
