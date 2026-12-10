import { type Ask, type Clock } from '@sirus/contracts'
import type { AppBroker } from './grant-store.js'
import type { HelperClient } from './helper-client.js'
import type { Observation, ObservationSource } from './observation.js'

/** Everything the computer tools need from outside. Nothing here is global. */
export interface ComputerDeps {
  readonly helper: HelperClient
  readonly broker: AppBroker
  /** Puts approval cards in front of the user. */
  readonly ask: Ask
  readonly clock: Clock
  readonly sleep: (ms: number) => Promise<void>
  /** The model can look at an image. Screenshots are refused otherwise. */
  readonly hasVision: boolean
  /** How long to let a window settle after an action before looking again. */
  readonly settleMs?: number
  /**
   * Which sensitive actions still ask the user: `all` (the default: send, delete, submit, pay,
   * settings), `critical` (only paying and deleting) or `payments` (only paying), the last for
   * a chat that has been told not to ask.
   */
  readonly sensitiveAsks?: 'all' | 'critical' | 'payments'
  /**
   * Grant an app's read and act access on demand, without a card. For a chat that has been told
   * not to ask. The deny list and SIRUS itself are still refused.
   */
  readonly autoGrant?: boolean
  /** The chat these tools run for: an approval for an app lasts for this chat only. */
  readonly session?: string
  /** A snapshot older than this is too stale to act on. */
  readonly staleAfterMs?: number
}

export const DEFAULT_SETTLE_MS = 200
export const DEFAULT_STALE_MS = 120_000

export interface Seen {
  readonly observation: Observation
  readonly at: number
}

/** The last thing seen, so `n` numbers mean something and replies can be diffs. */
export interface ObservationMemory {
  /** The latest observation from one source (`ax` numbers, `ocr` boxes). */
  get(source: ObservationSource): Seen | undefined
  record(observation: Observation, at: number): void
  lastActionFailed(): boolean
  setActionFailed(failed: boolean): void
}

export function createObservationMemory(): ObservationMemory {
  let seen: ReadonlyMap<ObservationSource, Seen> = new Map()
  let failed = false
  return {
    get: (source) => seen.get(source),
    record(observation, at) {
      seen = new Map([...seen, [observation.source, { observation, at }]])
    },
    lastActionFailed: () => failed,
    setActionFailed(value) {
      failed = value
    },
  }
}

/** The text SIRUS last put on the clipboard, so a paste can be classified like typed text. */
export interface ClipboardTracker {
  /** The text SIRUS set, or undefined when it never did. */
  get(): string | undefined
  set(text: string | undefined): void
}

export function createClipboardTracker(): ClipboardTracker {
  let text: string | undefined
  return {
    get: () => text,
    set(value) {
      text = value
    },
  }
}

/** Runs jobs one at a time, in order. A failed job does not block the ones after it. */
export interface SerialQueue {
  run<T>(job: () => Promise<T>): Promise<T>
}

export function createSerialQueue(): SerialQueue {
  let tail: Promise<unknown> = Promise.resolve()
  return {
    run(job) {
      const next = tail.then(job, job)
      tail = next.catch(() => undefined)
      return next
    },
  }
}

export interface ComputerRuntime {
  readonly deps: ComputerDeps
  readonly memory: ObservationMemory
  readonly clipboard: ClipboardTracker
  /** Actions go through this so a timed-out one cannot overlap the next. */
  readonly actions: SerialQueue
}
