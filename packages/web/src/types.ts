import { z } from 'zod'

/** A fetch function; the global `fetch` fits, and tests pass a fake. */
export type FetchFn = (input: string, init?: RequestInit) => Promise<Response>

export const TIME_RANGES = ['day', 'week', 'month', 'year'] as const
export type TimeRange = (typeof TIME_RANGES)[number]

export const SearchResultSchema = z.strictObject({
  title: z.string().min(1),
  url: z.string().min(1),
  snippet: z.string(),
  engine: z.string().min(1).optional(),
  publishedAt: z.string().min(1).optional(),
  /** True for reference lookups (an encyclopedia, an answer box): leads to read, not a ranked web search. */
  referenceOnly: z.boolean().optional(),
})

export type SearchResult = Readonly<z.infer<typeof SearchResultSchema>>

export interface SearchOptions {
  readonly limit: number
  readonly timeRange?: TimeRange
  readonly signal?: AbortSignal
}

/** One way to run a web search. Providers throw `SirusError` when they cannot answer. */
export interface SearchProvider {
  readonly id: string
  /** When it resolves false the chain skips this provider without counting it as tried. */
  isAvailable?(): Promise<boolean>
  search(query: string, options: SearchOptions): Promise<readonly SearchResult[]>
}

/** Run a program without a shell (same shape as `ExecFn` in `@sirus/platform`). */
export type ExecFn = (
  command: string,
  args: readonly string[],
  options?: {
    readonly input?: string
    readonly cwd?: string
    /** Added to the process environment for this one run (the whole environment when `inheritEnv` is false). */
    readonly env?: Readonly<Record<string, string>>
    /** False runs the program with only `env`, none of the parent's variables. Defaults to true. */
    readonly inheritEnv?: boolean
    readonly timeoutMs?: number
    readonly signal?: AbortSignal
  },
) => Promise<{ readonly code: number | null; readonly stdout: string; readonly stderr: string }>

/** A clock the rate limiter and caches read, so tests control time. */
export interface WebClock {
  now(): number
  sleep(ms: number, signal?: AbortSignal): Promise<void>
}

export const systemWebClock: WebClock = {
  now: () => Date.now(),
  sleep: (ms, signal) =>
    new Promise((resolve) => {
      const timer = setTimeout(resolve, ms)
      signal?.addEventListener(
        'abort',
        () => {
          clearTimeout(timer)
          resolve()
        },
        { once: true },
      )
    }),
}
