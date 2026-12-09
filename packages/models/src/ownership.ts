import type { LoadedModel } from '@sirus/contracts'

/** How long a load SIRUS asked for may take to appear in the runtime before it is given up on. */
export const PENDING_LOAD_MS = 5 * 60_000

interface Owned {
  readonly since: number
  /** The runtime has been seen holding it. */
  readonly confirmed: boolean
}

interface State {
  /** Loaded and not loaded by SIRUS, as of the last look. Never ownable while it stays loaded. */
  readonly foreign: ReadonlySet<string>
  readonly owned: ReadonlyMap<string, Owned>
}

const EMPTY: State = { foreign: new Set(), owned: new Map() }

/**
 * Which loaded models SIRUS itself loaded, in memory for the life of one core process. The
 * rule that matters: a model that was already loaded when SIRUS first saw it is never owned,
 * however long SIRUS keeps using it, so SIRUS never unloads what another app may be using.
 */
export interface Ownership {
  /** Look at what the runtime holds now. Call it with every fresh `/api/ps` reading. */
  observe(loaded: readonly LoadedModel[], nowMs: number): void
  /** SIRUS is about to cold-load `name` (nothing was holding it a moment ago). */
  recordLoad(name: string, nowMs: number): void
  isOwned(name: string): boolean
  /** Owned models, whether or not they have appeared yet (a snapshot). */
  ownedNames(): ReadonlySet<string>
  /** Owned models the runtime holds as of the last look, sorted. */
  ownedLoaded(): readonly string[]
}

/** The next state after looking at the runtime (pure). */
export function observeModels(state: State, loaded: readonly LoadedModel[], nowMs: number): State {
  const present = new Set(loaded.map((model) => model.name))
  const owned = new Map<string, Owned>()
  for (const [name, entry] of state.owned) {
    if (present.has(name)) owned.set(name, { ...entry, confirmed: true })
    else if (!entry.confirmed && nowMs - entry.since <= PENDING_LOAD_MS) owned.set(name, entry)
  }
  const foreign = new Set([...present].filter((name) => !owned.has(name)))
  return { foreign, owned }
}

/** The next state after SIRUS decides to cold-load `name` (pure). A foreign model stays foreign. */
export function recordColdLoad(state: State, name: string, nowMs: number): State {
  if (state.foreign.has(name)) return state
  return { ...state, owned: new Map([...state.owned, [name, { since: nowMs, confirmed: false }]]) }
}

export function createOwnership(): Ownership {
  let state: State = EMPTY
  let lastPresent: ReadonlySet<string> = new Set()
  return {
    observe(loaded, nowMs) {
      state = observeModels(state, loaded, nowMs)
      lastPresent = new Set(loaded.map((model) => model.name))
    },
    recordLoad(name, nowMs) {
      state = recordColdLoad(state, name, nowMs)
    },
    isOwned: (name) => state.owned.has(name),
    ownedNames: () => new Set(state.owned.keys()),
    ownedLoaded: () => [...state.owned.keys()].filter((name) => lastPresent.has(name)).sort(),
  }
}
