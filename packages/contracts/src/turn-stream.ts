import { isTerminalTurnState } from './turn-state.js'
import type { TurnEvent } from './turn-event.js'

type Check = (events: readonly TurnEvent[]) => readonly string[]

const isTerminal = (event: TurnEvent): boolean =>
  event.type === 'turn.state' && isTerminalTurnState(event.state)

const checkEnvelope: Check = (events) => {
  const turnId = events[0]?.turnId
  return events.flatMap((event, index) => {
    const previous = events[index - 1]
    return [
      ...(event.seq === index ? [] : [`seq ${String(event.seq)} at index ${String(index)}`]),
      ...(event.turnId === turnId
        ? []
        : [`turnId ${event.turnId} at index ${String(index)} differs from ${String(turnId)}`]),
      ...(previous !== undefined && Date.parse(event.ts) < Date.parse(previous.ts)
        ? [`ts goes backwards at index ${String(index)}`]
        : []),
    ]
  })
}

const checkBoundaries: Check = (events) => {
  const finals = events.filter((event) => event.type === 'final').length
  const firstTerminal = events.findIndex(isTerminal)
  const last = events.at(-1)
  return [
    ...(events[0]?.type === 'turn.started' ? [] : ['first event must be turn.started']),
    ...(finals === 1 ? [] : [`expected exactly one final, got ${String(finals)}`]),
    ...(last !== undefined && isTerminal(last) ? [] : ['last event must be a terminal turn.state']),
    ...(firstTerminal >= 0 && firstTerminal < events.length - 1
      ? ['events after the terminal turn.state']
      : []),
  ]
}

/** The id that pairs an event with its partner (step or tool call), if any. */
function pairId(event: TurnEvent): string | undefined {
  if (event.type === 'step.started') return event.stepId
  if (event.type === 'tool.call' || event.type === 'tool.result') return event.callId
  return undefined
}

const hasEarlier = (before: readonly TurnEvent[], type: TurnEvent['type'], id: string): boolean =>
  before.some((event) => event.type === type && pairId(event) === id)

function pairProblem(event: TurnEvent, before: readonly TurnEvent[]): string | undefined {
  if (event.type === 'step.finished' && !hasEarlier(before, 'step.started', event.stepId)) {
    return `step ${event.stepId} finished before it started`
  }
  if (event.type !== 'tool.result') return undefined
  if (!hasEarlier(before, 'tool.call', event.callId)) {
    return `tool.result ${event.callId} has no tool.call`
  }
  if (hasEarlier(before, 'tool.result', event.callId)) {
    return `call ${event.callId} has more than one result`
  }
  return undefined
}

const checkPairs: Check = (events) =>
  events.flatMap((event, index) => pairProblem(event, events.slice(0, index)) ?? [])

const checkCompleteness: Check = (events) => {
  const count = (type: TurnEvent['type'], id: string): number =>
    events.filter((event) => event.type === type && pairId(event) === id).length
  return events.flatMap((event) => {
    if (event.type === 'tool.call' && count('tool.result', event.callId) === 0) {
      return [`tool.call ${event.callId} has no tool.result`]
    }
    if (event.type !== 'step.started') return []
    const finished = events.filter(
      (other) => other.type === 'step.finished' && other.stepId === event.stepId,
    ).length
    if (finished === 0) return [`step ${event.stepId} started but never finished`]
    return finished > 1 ? [`step ${event.stepId} finished more than once`] : []
  })
}

/**
 * Check a finished turn's events against the stream rules: starts with
 * `turn.started`, gapless seq from 0, one turnId, time never goes backwards,
 * exactly one `final`, ends with a terminal `turn.state` and nothing after it,
 * every `tool.result` answers one earlier `tool.call` and every `tool.call` gets
 * one, and steps finish only after they start and every started step finishes. Returns the problems found; empty means valid.
 */
export function checkTurnStream(events: readonly TurnEvent[]): readonly string[] {
  if (events.length === 0) return ['stream is empty']
  return [checkEnvelope, checkBoundaries, checkPairs, checkCompleteness].flatMap((check) =>
    check(events),
  )
}
