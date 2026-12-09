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

export interface ComputerRuntime {
  readonly deps: ComputerDeps
  readonly memory: ObservationMemory
}
