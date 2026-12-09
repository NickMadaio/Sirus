import {
  isSirusError,
  type ChatRequest,
  type ModelDetails,
  type ModelInfo,
  type ModelProvider,
  type ProviderChunk,
} from '@sirus/contracts'

/** How long a list of installed models, or one model's details, is trusted. */
export const ROSTER_TTL_MS = 30_000

/**
 * What is installed and what each model can do, kept for a short while so a turn does not ask the
 * runtime for it again before every first word. What is loaded is never kept: that is read fresh
 * every turn. A model pulled a moment ago is found by `refresh`, which the caller uses when a name
 * is missing from the list.
 */
export interface RosterCache {
  list(): Promise<readonly ModelInfo[]>
  /** Ask the runtime again and keep the answer. */
  refresh(): Promise<readonly ModelInfo[]>
  show(name: string): Promise<ModelDetails>
  /** A model turned out to be missing: drop its details and the list, so the next look is fresh. */
  forget(name: string): void
}

interface Kept<T> {
  readonly at: number
  readonly value: Promise<T>
}

export function createRosterCache(
  provider: Pick<ModelProvider, 'listModels' | 'showModel'>,
  now: () => number,
  ttlMs: number = ROSTER_TTL_MS,
): RosterCache {
  let roster: Kept<readonly ModelInfo[]> | undefined
  let details: ReadonlyMap<string, Kept<ModelDetails>> = new Map()
  const fresh = (kept: Kept<unknown> | undefined): boolean =>
    kept !== undefined && now() - kept.at < ttlMs

  // The requests are shared between turns, so one turn's cancel must not fail another's look.
  const fetchRoster = (): Promise<readonly ModelInfo[]> => {
    const value = provider.listModels()
    const kept = { at: now(), value }
    roster = kept
    // A failure is not kept, so the next turn asks again.
    value.catch(() => {
      if (roster === kept) roster = undefined
    })
    return value
  }

  return {
    list: () => (roster !== undefined && fresh(roster) ? roster.value : fetchRoster()),
    refresh: fetchRoster,
    forget: (name) => {
      roster = undefined
      details = new Map([...details].filter(([key]) => key !== name))
    },
    show: (name) => {
      const hit = details.get(name)
      if (hit !== undefined && fresh(hit)) return hit.value
      const value = provider.showModel(name)
      const kept = { at: now(), value }
      details = new Map([...details, [name, kept]])
      value.catch(() => {
        if (details.get(name) === kept) {
          details = new Map([...details].filter(([key]) => key !== name))
        }
      })
      return value
    },
  }
}

/**
 * The provider, with a request that finds its model missing (removed or renamed since the list
 * was kept) telling the cache to forget it. The error still goes on to the caller.
 */
export function forgetMissing(
  provider: ModelProvider,
  cache: Pick<RosterCache, 'forget'>,
): ModelProvider {
  async function* chat(request: ChatRequest, signal: AbortSignal): AsyncGenerator<ProviderChunk> {
    try {
      yield* provider.chat(request, signal)
    } catch (error) {
      if (isSirusError(error) && error.code === 'model_not_found') cache.forget(request.model)
      throw error
    }
  }
  return { ...provider, chat }
}
