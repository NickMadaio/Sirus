import { LOOP_LIMITS, type TurnEnding, type TurnEvent } from '@sirus/contracts'

/** Three failed attempts in a turn (the first plus the loop's two retries) is a pattern. */
export const VALIDATION_FAILURE_LIMIT = LOOP_LIMITS.validationRetries + 1
/** Using this share of the step cap, or more, means the model is struggling to finish. */
export const STEP_CAP_PROXIMITY = 0.8

export type EscalationReason =
  'validation_failures' | 'loop_detected' | 'step_cap' | 'step_cap_near' | 'cannot_do'

/** What a turn did, as far as escalation cares. */
export interface EscalationStats {
  /** Tool calls the model got wrong, in a form the loop could not run. */
  readonly validationFailures: number
  /** The identical-call guard stopped the turn. */
  readonly loopDetected: boolean
  readonly stepsUsed: number
  readonly stepCap: number
  readonly ending: TurnEnding
  /** The model said, in its answer, that it could not do this. */
  readonly saidCannot: boolean
}

export interface EscalationVerdict {
  readonly escalate: boolean
  readonly reasons: readonly EscalationReason[]
}

/**
 * Whether a turn shows signs that a larger model should be offered. Pure. A cancelled turn
 * never escalates. A clean answer escalates only if the model itself said it could not do the
 * task; every other signal means the turn did not end well.
 */
export function shouldEscalate(stats: EscalationStats): EscalationVerdict {
  if (stats.ending === 'cancelled') return { escalate: false, reasons: [] }
  if (stats.ending === 'answered') {
    return stats.saidCannot
      ? { escalate: true, reasons: ['cannot_do'] }
      : { escalate: false, reasons: [] }
  }
  const reasons: readonly EscalationReason[] = [
    ...(stats.validationFailures >= VALIDATION_FAILURE_LIMIT
      ? (['validation_failures'] as const)
      : []),
    ...(stats.loopDetected ? (['loop_detected'] as const) : []),
    ...(stats.ending === 'step_cap' ? (['step_cap'] as const) : []),
    ...(stats.ending !== 'step_cap' &&
    stats.stepCap > 0 &&
    stats.stepsUsed / stats.stepCap >= STEP_CAP_PROXIMITY
      ? (['step_cap_near'] as const)
      : []),
    ...(stats.saidCannot ? (['cannot_do'] as const) : []),
  ]
  return { escalate: reasons.length > 0, reasons }
}

const CANNOT_PATTERN = new RegExp(
  [
    String.raw`\bi (?:can(?:no|')t|could(?:n't| not)|am (?:not able|unable)|do not (?:know how|have the ability))`,
    String.raw`\bi'm (?:not able|unable)`,
    String.raw`\b(?:this|that|it)(?:'s| is) (?:beyond|too (?:hard|complex|difficult))`,
  ].join('|'),
  'i',
)

/** Whether an answer admits defeat ("I can't", "I'm unable to"). */
export const saysCannot = (text: string): boolean => CANNOT_PATTERN.test(text.replaceAll('’', "'"))

const VALIDATION_CODES = new Set(['validation', 'invalid_tool_call'])

function countValidationFailures(events: readonly TurnEvent[]): number {
  return events.reduce((total, event) => {
    if (event.type === 'tool.result' && VALIDATION_CODES.has(event.error?.code ?? '')) {
      return total + 1
    }
    // The loop gives up on a reply after its retries and reports only that, as one error.
    return event.type === 'error' && event.error.code === 'invalid_tool_call'
      ? total + VALIDATION_FAILURE_LIMIT
      : total
  }, 0)
}

/** Read a finished turn's events into stats. `undefined` when the turn has no `final` yet. */
export function statsFromEvents(
  events: readonly TurnEvent[],
  stepCap: number,
): EscalationStats | undefined {
  const final = events.find((event) => event.type === 'final')
  if (final?.type !== 'final') return undefined
  const { ending, summary, couldNotDo } = final.result
  return {
    validationFailures: countValidationFailures(events),
    loopDetected: ending === 'loop_detected',
    stepsUsed: events.filter((event) => event.type === 'step.started').length,
    stepCap,
    ending,
    saidCannot: ending === 'answered' && (saysCannot(summary) || couldNotDo.length > 0),
  }
}

const WORDS: Readonly<Record<EscalationReason, string>> = {
  validation_failures: 'it kept producing tool calls that could not run',
  loop_detected: 'it repeated the same call',
  step_cap: 'it ran out of steps',
  step_cap_near: 'it came close to the step limit',
  cannot_do: 'it said it could not do this',
}

/** One plain line saying why a larger model is suggested. */
export function escalationNote(model: string, reasons: readonly EscalationReason[]): string {
  const why = reasons.map((reason) => WORDS[reason]).join(' and ')
  return `${model} struggled: ${why}. A larger model may do better.`
}
