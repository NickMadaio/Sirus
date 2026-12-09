import {
  toSirusError,
  type ChatMessage,
  type TurnDeps,
  type TurnEvent,
  type RunTurn,
  type TurnInput,
  type TurnResult,
} from '@sirus/contracts'
import { collectSources } from '@sirus/web'
import type { Assembly } from './assemble.js'
import type { ConcreteSkill } from './config.js'
import type { EventFeed } from './feed.js'
import { exchangeMessages, historyBudgetChars, trimHistory } from './history.js'
import type { SessionStore } from './session-store.js'

const DEFAULT_TITLE = 'New chat'
const TITLE_CHARS = 60

export interface PumpJob {
  readonly assembly: Assembly
  readonly store: SessionStore
  readonly sessionId: string
  readonly input: TurnInput
  readonly deps: TurnDeps
  /** Runs the turn; the plain loop unless the router wraps it (orchestrator mode). */
  readonly run?: RunTurn
  readonly skill: ConcreteSkill
  /** The session's history before this turn, and whether this is its first turn. */
  readonly priorHistory: readonly ChatMessage[]
  readonly firstTurn: boolean
  readonly numCtx: number
  readonly feed: EventFeed<TurnEvent>
  /** Called for every event after it is saved: the core fans it out to subscribers. */
  readonly publish: (event: TurnEvent) => void
  /** Called once the turn is saved, just before the feed ends: the session is free again. */
  readonly release: () => void
}

/** A research answer lists exactly the pages `read_page` returned. Other skills pass through. */
function withSources(event: TurnEvent, seen: readonly TurnEvent[], job: PumpJob): TurnEvent {
  if (event.type !== 'final' || job.skill !== 'research') return event
  const sources = collectSources(seen, { titleFor: (url) => job.assembly.reader.titleOf(url) })
  return { ...event, result: { ...event.result, sources: [...sources] } }
}

function recordEvent(job: PumpJob, event: TurnEvent): Promise<void> {
  const { assembly, store, sessionId, input } = job
  assembly.trace.write({ ts: event.ts, turnId: input.turnId, kind: 'event', data: { ...event } })
  return store.appendEvents(sessionId, [event]).catch((error: unknown) => {
    assembly.trace.write({
      ts: event.ts,
      turnId: input.turnId,
      kind: 'error',
      data: { where: 'session-events', message: toSirusError(error).message },
    })
  })
}

async function commit(job: PumpJob, seen: readonly TurnEvent[], result: TurnResult | undefined) {
  const { store, sessionId, input } = job
  const exchange = exchangeMessages(input.text, seen, result?.summary ?? '')
  const history = trimHistory([...job.priorHistory, ...exchange], historyBudgetChars(job.numCtx))
  if (job.firstTurn) {
    const current = await store.read(sessionId)
    if (current.title === DEFAULT_TITLE) {
      await store.update(sessionId, { title: input.text.trim().slice(0, TITLE_CHARS) })
    }
  }
  await store.commitTurn(sessionId, input.turnId, history)
}

/**
 * Drive one turn to its end: stream the loop's events into the feed, the session log, the trace
 * and the subscribers, then save the history for the next turn. Never rejects; it runs whether
 * or not anyone reads the feed.
 */
export async function pumpTurn(job: PumpJob): Promise<TurnResult | undefined> {
  const { assembly, input, deps } = job
  let seen: readonly TurnEvent[] = []
  let result: TurnResult | undefined
  let writes: readonly Promise<void>[] = []
  try {
    for await (const raw of (job.run ?? assembly.runTurn)(input, deps)) {
      const event = withSources(raw, seen, job)
      seen = [...seen, event]
      if (event.type === 'final') result = event.result
      writes = [...writes, recordEvent(job, event)]
      job.feed.push(event)
      job.publish(event)
    }
  } catch (error) {
    assembly.trace.write({
      ts: new Date(assembly.clock.now()).toISOString(),
      turnId: input.turnId,
      kind: 'error',
      data: { where: 'turn', message: toSirusError(error).message },
    })
  } finally {
    await Promise.all(writes)
    await commit(job, seen, result).catch(() => undefined)
    await assembly.trace.flush().catch(() => undefined)
    job.release()
    job.feed.end()
  }
  return result
}
