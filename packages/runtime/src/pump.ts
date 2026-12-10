import {
  forPersistence,
  toIsoTimestamp,
  toSirusError,
  type ChatMessage,
  type TurnDeps,
  type TurnEvent,
  type RunTurn,
  type TurnEventPayload,
  type TurnInput,
  type TurnResult,
} from '@sirus/contracts'
import { collectSources } from '@sirus/web'
import type { Assembly } from './assemble.js'
import type { ConcreteSkill } from './config.js'
import type { EventFeed } from './feed.js'
import { exchangeMessages, trimHistory } from './history.js'
import type { SessionStore } from './session-store.js'
import type { SideChannel } from './side-channel.js'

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
  /** The most characters of history to save; older exchanges go past it. */
  readonly historyMaxChars: number
  /** The session's breadcrumb nonce when compaction is on: its first message and breadcrumb are kept. */
  readonly pinNonce: string | undefined
  /** Runs once the turn's history is saved (the brain's note of a compaction). */
  readonly afterCommit: () => Promise<void>
  readonly feed: EventFeed<TurnEvent>
  /** Called for every event after it is saved: the core fans it out to subscribers. */
  readonly publish: (event: TurnEvent) => void
  /** Called once the turn is saved, just before the feed ends: the session is free again. */
  readonly release: () => void
  /** Events from tools that ask the user themselves; they join the turn's stream in order. */
  readonly side?: SideChannel
}

/**
 * The answer's sources: what its tools returned (search results, pages read or opened in the
 * browser), numbered the way the answer cites them. A research answer always carries the list;
 * any other skill only when it used the web.
 */
function withSources(event: TurnEvent, seen: readonly TurnEvent[], job: PumpJob): TurnEvent {
  if (event.type !== 'final') return event
  const sources = collectSources(seen, {
    titleFor: (url) => job.assembly.reader.titleOf(url),
    answer: event.result.summary,
  })
  if (sources.length === 0 && job.skill !== 'research') return event
  return { ...event, result: { ...event.result, sources: [...sources] } }
}

function recordEvent(job: PumpJob, event: TurnEvent): Promise<void> {
  const { assembly, store, sessionId, input } = job
  // Saved copies never carry an approval card's diff: it is note text, shown live and then gone.
  const saved = forPersistence(event)
  assembly.trace.write({ ts: event.ts, turnId: input.turnId, kind: 'event', data: { ...saved } })
  return store.appendEvents(sessionId, [saved]).catch((error: unknown) => {
    assembly.trace.write({
      ts: event.ts,
      turnId: input.turnId,
      kind: 'error',
      data: { where: 'session-events', message: toSirusError(error).message },
    })
  })
}

/**
 * What the runtime counted for this turn's prompt, when it can calibrate the next estimate:
 * one step (so the count is of one prompt) and nothing dropped from the front of the history.
 */
function promptCalibration(job: PumpJob, result: TurnResult | undefined, kept: boolean) {
  const stats = result?.stats
  if (!kept || stats?.steps !== 1 || stats.promptTokens <= 0) return undefined
  return { tokens: stats.promptTokens, messageCount: job.priorHistory.length + 1 }
}

async function commit(job: PumpJob, seen: readonly TurnEvent[], result: TurnResult | undefined) {
  const { store, sessionId, input } = job
  const exchange = exchangeMessages(input.text, seen, result?.summary ?? '')
  const full = [...job.priorHistory, ...exchange]
  const pin = job.pinNonce === undefined ? undefined : { nonce: job.pinNonce }
  const history = trimHistory(full, job.historyMaxChars, pin)
  if (job.firstTurn) {
    const current = await store.read(sessionId)
    if (current.title === DEFAULT_TITLE) {
      await store.update(sessionId, { title: input.text.trim().slice(0, TITLE_CHARS) })
    }
  }
  await store.commitTurn(sessionId, input.turnId, history, {
    lastPrompt: promptCalibration(job, result, history.length === full.length),
    crumbNonce: job.pinNonce,
  })
  await job.afterCommit().catch(() => undefined)
}

/**
 * Drive one turn to its end: stream the loop's events into the feed, the session log, the trace
 * and the subscribers, then save the history for the next turn. Never rejects; it runs whether
 * or not anyone reads the feed. Events of the turn itself are numbered here, so cards a tool
 * asks for in the middle of a step keep the sequence gapless.
 */
export async function pumpTurn(job: PumpJob): Promise<TurnResult | undefined> {
  const { assembly, input, deps } = job
  let seen: readonly TurnEvent[] = []
  let result: TurnResult | undefined
  let writes: readonly Promise<void>[] = []
  let seq = 0
  const take = (event: TurnEvent): void => {
    seen = [...seen, event]
    if (event.type === 'final') result = event.result
    writes = [...writes, recordEvent(job, event)]
    job.feed.push(event)
    job.publish(event)
  }
  const mine = (event: TurnEvent): boolean =>
    event.turnId === input.turnId && event.parentId === undefined
  /**
   * The words of a reply being written are for whoever is watching now: they are published to
   * subscribers, and not saved, traced or put in the turn's feed (the `final` replaces them). They reuse the last saved event's seq so the
   * saved numbering has no gaps.
   */
  const liveOnly = (event: TurnEvent): void => {
    const live = mine(event) ? { ...event, seq: Math.max(0, seq - 1) } : event
    job.publish(live)
  }
  const sideSink = (payload: TurnEventPayload): void => {
    const ts = toIsoTimestamp(assembly.clock.now())
    take({ ...payload, turnId: input.turnId, seq, ts })
    seq += 1
  }
  try {
    for await (const raw of (job.run ?? assembly.runTurn)(input, deps)) {
      const event = withSources(raw, seen, job)
      if (event.type === 'answer.delta') {
        liveOnly(event)
        continue
      }
      take(mine(event) ? { ...event, seq } : event)
      if (mine(event)) seq += 1
      // Side events (cards, notes) may follow once the turn has opened.
      if (seen.length === 1) job.side?.attach(sideSink)
    }
  } catch (error) {
    assembly.trace.write({
      ts: new Date(assembly.clock.now()).toISOString(),
      turnId: input.turnId,
      kind: 'error',
      data: { where: 'turn', message: toSirusError(error).message },
    })
  } finally {
    // A tool still waiting on the user may not add events once the turn's own are done.
    job.side?.close()
    await Promise.all(writes)
    await commit(job, seen, result).catch(() => undefined)
    await assembly.trace.flush().catch(() => undefined)
    job.release()
    job.feed.end()
  }
  return result
}
