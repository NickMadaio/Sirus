import { isSirusError, SirusError } from '@sirus/contracts'
import { dedupeResults } from './url.js'
import type { SearchOptions, SearchProvider, SearchResult } from './types.js'

export interface SearchAttempt {
  readonly provider: string
  readonly outcome: 'answered' | 'empty' | 'failed'
  readonly detail?: string
}

export interface SearchOutcome {
  /** The provider that answered; undefined when none did. */
  readonly provider: string | undefined
  readonly results: readonly SearchResult[]
  readonly attempts: readonly SearchAttempt[]
  /** Providers that were switched off or not set up, so were not asked. */
  readonly skipped?: readonly string[]
}

export interface SearchChain {
  readonly providerIds: readonly string[]
  search(query: string, options: SearchOptions): Promise<SearchOutcome>
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** Try providers in order; fall through on failure or empty results, and record who answered. */
export function createSearchChain(providers: readonly SearchProvider[]): SearchChain {
  return {
    providerIds: providers.map((provider) => provider.id),
    async search(query, options) {
      const attempts: SearchAttempt[] = []
      const skipped: string[] = []
      for (const provider of providers) {
        if (options.signal?.aborted === true) throw new SirusError('cancelled', 'Search cancelled.')
        try {
          if (provider.isAvailable !== undefined && !(await provider.isAvailable())) {
            skipped.push(provider.id)
            continue
          }
          const raw = await provider.search(query, options)
          const results = dedupeResults(raw).slice(0, options.limit)
          if (results.length > 0) {
            return {
              provider: provider.id,
              results,
              attempts: [...attempts, answered(provider)],
              skipped,
            }
          }
          attempts.push({ provider: provider.id, outcome: 'empty' })
        } catch (error) {
          if (isSirusError(error) && error.code === 'cancelled') throw error
          attempts.push({ provider: provider.id, outcome: 'failed', detail: describe(error) })
        }
      }
      return { provider: undefined, results: [], attempts, skipped }
    },
  }
}

function answered(provider: SearchProvider): SearchAttempt {
  return { provider: provider.id, outcome: 'answered' }
}
