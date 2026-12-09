import { describe, expect, it } from 'vitest'
import {
  createEventSequencer,
  createFixedClock,
  type TurnEvent,
  type TurnEventPayload,
} from '@sirus/contracts'
import {
  escalationNote,
  saysCannot,
  shouldEscalate,
  statsFromEvents,
  type EscalationStats,
} from './escalation.js'
import { ending, stepPayloads } from './testing.js'

const calm: EscalationStats = {
  validationFailures: 0,
  loopDetected: false,
  stepsUsed: 3,
  stepCap: 25,
  ending: 'answered',
  saidCannot: false,
}

describe('shouldEscalate', () => {
  it('stays quiet for a clean answer, a modest step count and a few validation slips', () => {
    expect(shouldEscalate(calm)).toEqual({ escalate: false, reasons: [] })
    expect(shouldEscalate({ ...calm, validationFailures: 2 }).escalate).toBe(false)
    expect(shouldEscalate({ ...calm, stepsUsed: 24 }).escalate).toBe(false)
    expect(shouldEscalate({ ...calm, ending: 'failed', validationFailures: 2 }).escalate).toBe(
      false,
    )
  })

  it('fires on three validation failures in a turn that did not finish', () => {
    const verdict = shouldEscalate({ ...calm, ending: 'failed', validationFailures: 3 })
    expect(verdict).toEqual({ escalate: true, reasons: ['validation_failures'] })
  })

  it('fires on a loop-guard abort', () => {
    const verdict = shouldEscalate({ ...calm, ending: 'loop_detected', loopDetected: true })
    expect(verdict.reasons).toEqual(['loop_detected'])
  })

  it('fires at 80% of the step cap, and on the cap itself', () => {
    const near = shouldEscalate({ ...calm, ending: 'failed', stepsUsed: 20 })
    expect(near.reasons).toEqual(['step_cap_near'])
    expect(shouldEscalate({ ...calm, ending: 'failed', stepsUsed: 19 }).escalate).toBe(false)
    const capped = shouldEscalate({ ...calm, ending: 'step_cap', stepsUsed: 25 })
    expect(capped.reasons).toEqual(['step_cap'])
  })

  it('fires when the model says it cannot do the task', () => {
    expect(shouldEscalate({ ...calm, saidCannot: true })).toEqual({
      escalate: true,
      reasons: ['cannot_do'],
    })
  })

  it('lists every signal that fired', () => {
    const verdict = shouldEscalate({
      ...calm,
      ending: 'loop_detected',
      loopDetected: true,
      validationFailures: 4,
      stepsUsed: 22,
    })
    expect(verdict.reasons).toEqual(['validation_failures', 'loop_detected', 'step_cap_near'])
  })

  it('never fires for a cancelled turn, whatever else is true', () => {
    const stats = {
      ...calm,
      ending: 'cancelled',
      validationFailures: 9,
      stepsUsed: 25,
      saidCannot: true,
    } as const
    expect(shouldEscalate(stats).escalate).toBe(false)
  })

  it('ignores a zero step cap', () => {
    expect(shouldEscalate({ ...calm, ending: 'failed', stepCap: 0, stepsUsed: 5 }).escalate).toBe(
      false,
    )
  })

  it('does not escalate a clean answer that merely used many steps', () => {
    expect(shouldEscalate({ ...calm, stepsUsed: 25 }).escalate).toBe(false)
  })
})

describe('saysCannot', () => {
  it.each([
    "I can't do that with these tools.",
    'I am unable to open the file.',
    "I'm not able to.",
    'This is beyond what I can do.',
    'I couldn’t find a way.',
  ])('hears defeat in %s', (text) => {
    expect(saysCannot(text)).toBe(true)
  })

  it.each([
    'The function returns 3.',
    "You can't use X with Y, so use Z.",
    'Done: all tests pass.',
    'I can help with that.',
  ])('hears none in %s', (text) => {
    expect(saysCannot(text)).toBe(false)
  })
})

function eventsOf(payloads: readonly TurnEventPayload[]): readonly TurnEvent[] {
  const stamp = createEventSequencer({
    turnId: 't',
    clock: createFixedClock(Date.parse('2026-12-09T10:00:00Z'), 1),
  })
  return payloads.map(stamp)
}

const callError = (
  code: 'validation' | 'invalid_tool_call' | 'tool_failed',
  id: string,
): readonly TurnEventPayload[] => [
  { type: 'tool.call', callId: id, name: 'read_file', label: 'Read', args: {} },
  {
    type: 'tool.result',
    callId: id,
    status: 'error',
    summary: 'bad',
    untrusted: false,
    durationMs: 1,
    error: { code, message: 'bad' },
  },
]

describe('statsFromEvents', () => {
  it('has nothing to say before the turn has a final event', () => {
    expect(statsFromEvents(eventsOf(stepPayloads(2)), 25)).toBeUndefined()
  })

  it('counts steps and reads the ending', () => {
    const stats = statsFromEvents(eventsOf([...stepPayloads(4), ...ending('answered')]), 25)
    expect(stats).toEqual({
      validationFailures: 0,
      loopDetected: false,
      stepsUsed: 4,
      stepCap: 25,
      ending: 'answered',
      saidCannot: false,
    })
  })

  it('counts invalid tool results, but not other tool failures', () => {
    const payloads = [
      ...callError('validation', 'a'),
      ...callError('invalid_tool_call', 'b'),
      ...callError('tool_failed', 'c'),
      ...ending('failed'),
    ]
    expect(statsFromEvents(eventsOf(payloads), 25)?.validationFailures).toBe(2)
  })

  it('reads the loop giving up on a reply as three failures', () => {
    const error = { code: 'invalid_tool_call', message: 'no', retryable: false } as const
    const payloads = [{ type: 'error', error, recoverable: false } as const, ...ending('failed')]
    expect(statsFromEvents(eventsOf(payloads), 25)?.validationFailures).toBe(3)
  })

  it('sees a loop-guard stop and an admission of defeat', () => {
    expect(statsFromEvents(eventsOf(ending('loop_detected')), 25)?.loopDetected).toBe(true)
    const stats = statsFromEvents(eventsOf(ending('answered', "I can't read that format.")), 25)
    expect(stats?.saidCannot).toBe(true)
  })
})

describe('escalationNote', () => {
  it('says plainly why, in words', () => {
    expect(escalationNote('small:4b', ['loop_detected', 'step_cap_near'])).toBe(
      'small:4b struggled: it repeated the same call and it came close to the step limit. A larger model may do better.',
    )
  })
})
