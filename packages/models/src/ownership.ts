import type { LoadedModel } from '@sirus/contracts'

/** How long a load SIRUS planned may stay unconfirmed before it is given up on. */
export const PENDING_LOAD_MS = 5 * 60_000
/** How far the runtime's expiry may differ from what SIRUS's own requests explain. */
export const EXPIRY_SLACK_MS = 5_000
/** How often a running core should look at the runtime to keep ownership honest. */
export const OWNERSHIP_POLL_MS = 30_000
/** The runtime's keep-alive when a request names none. */
const DEFAULT_KEEP_ALIVE_SECONDS = 300

/** Where a planned load is: the request has not gone out yet, or it has and has not streamed. */
export type LoadPhase = 'planned' | 'sent'

interface Pending {
  readonly numCtx: number
  readonly since: number
  readonly phase: LoadPhase
  readonly keepAliveMs: number | null
}

/** One load instance SIRUS made, as the runtime reported it when SIRUS confirmed it. */
interface Owned {
  readonly digest: string
  readonly contextLength: number
  readonly expiresAtMs: number
  /** null: kept forever, so the expiry carries no information. */
  readonly keepAliveMs: number | null
  readonly lastTouchMs: number
  readonly inflight: number
}

interface State {
  readonly pending: ReadonlyMap<string, Pending>
  readonly owned: ReadonlyMap<string, Owned>
}

const EMPTY: State = { pending: new Map(), owned: new Map() }

/**
 * Which loaded models SIRUS itself loaded, in memory for the life of one core process. The rule
 * is to fail closed: when anything is in doubt the model is not ours, because a missed unload is
 * harmless and a wrong one breaks another app. A model is owned only when SIRUS saw it absent,
 * sent the load itself, saw the reply start, and the runtime shows that instance at the context
 * SIRUS asked for. Ownership ends the moment any later look stops matching that instance.
 */
export interface Ownership {
  /** Look at what the runtime holds now. Call it with every fresh `/api/ps` reading. */
  observe(loaded: readonly LoadedModel[], nowMs: number): void
  /** SIRUS saw `name` absent and is about to load it at `numCtx`. */
  recordLoad(name: string, numCtx: number, nowMs: number): void
  phaseOf(name: string): LoadPhase | undefined
  /**
   * A chat request to `name` is about to go out. `loaded` is a fresh reading taken right before
   * it (needed while the load is still `planned`; `undefined` if it could not be read).
   */
  requestSent(
    name: string,
    loaded: readonly LoadedModel[] | undefined,
    nowMs: number,
    keepAliveSeconds: number | undefined,
  ): void
  /** The reply to a sent request began. `loaded` is a fresh reading (`undefined` if unreadable). */
  requestStreaming(name: string, loaded: readonly LoadedModel[] | undefined, nowMs: number): void
  /** The request finished, failed or was aborted. */
  requestEnded(name: string, nowMs: number): void
  isOwned(name: string): boolean
  /** Owned models (confirmed instances only). */
  ownedNames(): ReadonlySet<string>
  /** Owned models, sorted. After an `observe` every one of them is loaded. */
  ownedLoaded(): readonly string[]
  /** Whether there is anything a look at the runtime could settle. */
  tracking(): boolean
}

const keepAliveMs = (seconds: number | undefined): number | null => {
  const value = seconds ?? DEFAULT_KEEP_ALIVE_SECONDS
  return value < 0 ? null : value * 1000
}

const without = <V>(map: ReadonlyMap<string, V>, name: string): ReadonlyMap<string, V> =>
  new Map([...map].filter(([key]) => key !== name))

const withEntry = <V>(map: ReadonlyMap<string, V>, name: string, value: V) =>
  new Map([...map, [name, value]])

/** The expiry the runtime may show if only SIRUS's own requests touched the model. */
function latestExpected(entry: Owned, nowMs: number): number | undefined {
  if (entry.keepAliveMs === null) return undefined
  const touched = entry.inflight > 0 ? nowMs : entry.lastTouchMs
  return touched + entry.keepAliveMs + EXPIRY_SLACK_MS
}

/** The same instance, updated, or `undefined` when this look does not match what SIRUS loaded. */
function stillOurs(entry: Owned, seen: LoadedModel | undefined, nowMs: number): Owned | undefined {
  if (seen === undefined) return undefined
  if (seen.digest !== entry.digest || seen.contextLength !== entry.contextLength) return undefined
  const expiresAtMs = Date.parse(seen.expiresAt)
  if (Number.isNaN(expiresAtMs) || expiresAtMs <= nowMs) return undefined
  if (entry.keepAliveMs === null) return { ...entry, expiresAtMs }
  if (expiresAtMs < entry.expiresAtMs - EXPIRY_SLACK_MS) return undefined
  const ceiling = latestExpected(entry, nowMs)
  if (ceiling !== undefined && expiresAtMs > ceiling) return undefined
  return { ...entry, expiresAtMs: Math.max(expiresAtMs, entry.expiresAtMs) }
}

/** The next state after looking at the runtime (pure). */
export function observeModels(state: State, loaded: readonly LoadedModel[], nowMs: number): State {
  const byName = new Map(loaded.map((model) => [model.name, model]))
  const pending = new Map<string, Pending>()
  for (const [name, entry] of state.pending) {
    const expired = nowMs - entry.since > PENDING_LOAD_MS
    // Present before the request went out: someone else loaded it.
    if (!expired && !(entry.phase === 'planned' && byName.has(name))) pending.set(name, entry)
  }
  const owned = new Map<string, Owned>()
  for (const [name, entry] of state.owned) {
    const next = stillOurs(entry, byName.get(name), nowMs)
    if (next !== undefined) owned.set(name, next)
  }
  return { pending, owned }
}

function sent(
  state: State,
  name: string,
  loaded: readonly LoadedModel[] | undefined,
  nowMs: number,
  keepAliveSeconds: number | undefined,
): State {
  const entry = state.owned.get(name)
  if (entry !== undefined) {
    const next = {
      ...entry,
      inflight: entry.inflight + 1,
      lastTouchMs: nowMs,
      keepAliveMs: keepAliveMs(keepAliveSeconds),
    }
    return { ...state, owned: withEntry(state.owned, name, next) }
  }
  const plan = state.pending.get(name)
  if (plan === undefined || plan.phase !== 'planned') return state
  if (loaded === undefined || loaded.some((model) => model.name === name)) {
    return { ...state, pending: without(state.pending, name) }
  }
  const next: Pending = { ...plan, phase: 'sent', keepAliveMs: keepAliveMs(keepAliveSeconds) }
  return { ...state, pending: withEntry(state.pending, name, next) }
}

function streaming(
  state: State,
  name: string,
  loaded: readonly LoadedModel[] | undefined,
  nowMs: number,
): State {
  const plan = state.pending.get(name)
  if (plan === undefined || plan.phase !== 'sent') return state
  const pending = without(state.pending, name)
  const seen = loaded?.find((model) => model.name === name)
  const expiresAtMs = seen === undefined ? Number.NaN : Date.parse(seen.expiresAt)
  if (seen === undefined || seen.contextLength !== plan.numCtx || Number.isNaN(expiresAtMs)) {
    return { ...state, pending }
  }
  const entry: Owned = {
    digest: seen.digest,
    contextLength: seen.contextLength,
    expiresAtMs,
    keepAliveMs: plan.keepAliveMs,
    lastTouchMs: nowMs,
    inflight: 1,
  }
  return { pending, owned: withEntry(state.owned, name, entry) }
}

function ended(state: State, name: string, nowMs: number): State {
  const entry = state.owned.get(name)
  if (entry !== undefined) {
    const next = { ...entry, inflight: Math.max(0, entry.inflight - 1), lastTouchMs: nowMs }
    return { ...state, owned: withEntry(state.owned, name, next) }
  }
  // A load that ended without ever streaming (failed, aborted) is dropped at once.
  return { ...state, pending: without(state.pending, name) }
}

export function createOwnership(): Ownership {
  let state: State = EMPTY
  let present: ReadonlySet<string> = new Set()
  return {
    observe(loaded, nowMs) {
      present = new Set(loaded.map((model) => model.name))
      state = observeModels(state, loaded, nowMs)
    },
    recordLoad(name, numCtx, nowMs) {
      if (present.has(name) || state.owned.has(name) || state.pending.has(name)) return
      const plan: Pending = { numCtx, since: nowMs, phase: 'planned', keepAliveMs: null }
      state = { ...state, pending: withEntry(state.pending, name, plan) }
    },
    phaseOf: (name) => state.pending.get(name)?.phase,
    requestSent(name, loaded, nowMs, keepAliveSeconds) {
      state = sent(state, name, loaded, nowMs, keepAliveSeconds)
    },
    requestStreaming(name, loaded, nowMs) {
      state = streaming(state, name, loaded, nowMs)
    },
    requestEnded(name, nowMs) {
      state = ended(state, name, nowMs)
    },
    isOwned: (name) => state.owned.has(name),
    ownedNames: () => new Set(state.owned.keys()),
    ownedLoaded: () => [...state.owned.keys()].sort(),
    tracking: () => state.owned.size > 0 || state.pending.size > 0,
  }
}
