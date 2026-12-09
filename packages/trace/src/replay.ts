import {
  SirusError,
  TurnEventSchema,
  checkTurnStream,
  type TraceRecord,
  type TurnEvent,
} from '@sirus/contracts'

export interface ReplayOptions {
  /** Check the stream rules (default true). Turn off to replay a crashed turn. */
  readonly validate?: boolean
}

function invalid(message: string, details: Readonly<Record<string, unknown>>): SirusError {
  return new SirusError('validation', message, { details })
}

/** The turn's events in `seq` order, rebuilt from its `event` trace records. */
export function replayTurnEvents(
  records: readonly TraceRecord[],
  options: ReplayOptions = {},
): readonly TurnEvent[] {
  const events = records
    .filter((record) => record.kind === 'event')
    .map((record) => {
      const parsed = TurnEventSchema.safeParse(record.data)
      if (!parsed.success) {
        throw invalid('Trace holds an event that is not a valid TurnEvent', {
          issues: parsed.error.issues.map((issue) => issue.message),
        })
      }
      return parsed.data
    })
    .sort((a, b) => a.seq - b.seq)
  if (options.validate === false) return Object.freeze(events)
  const problems = checkTurnStream(events)
  if (problems.length > 0) throw invalid('Trace does not replay as a valid turn', { problems })
  return Object.freeze(events)
}
