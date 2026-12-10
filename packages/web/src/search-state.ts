import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { z } from 'zod'
import { CHALLENGE_BACKOFF_MS } from './browser-search.js'
import type { BrowserLimits, Cell } from './cell.js'
import { KEYLESS_COOLDOWN_MS } from './tavily-keyless.js'
import { systemWebClock, type WebClock } from './types.js'

export interface SearchLimits {
  /** Undefined until the scraper first runs. */
  readonly browser: Cell<BrowserLimits | undefined>
  /** When Tavily keyless may be asked again after a 429. */
  readonly tavilyCoolUntil: Cell<number>
}

const FileSchema = z.object({
  browser: z
    .object({
      blockedUntil: z.number().nonnegative(),
      windowStartedAt: z.number().nonnegative(),
      count: z.number().int().nonnegative(),
    })
    .optional(),
  tavily: z.object({ coolUntil: z.number().nonnegative() }).optional(),
})
type StateFile = z.infer<typeof FileSchema>

function readFileState(file: string | undefined): StateFile {
  if (file === undefined) return {}
  try {
    const parsed = FileSchema.safeParse(JSON.parse(readFileSync(file, 'utf8')))
    return parsed.success ? parsed.data : {}
  } catch {
    return {}
  }
}

/** Write to a temporary file and rename it over the real one, so a crash never leaves half a file. */
function writeFileState(file: string, state: StateFile): void {
  const temp = `${file}.${process.pid}.tmp`
  try {
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(temp, `${JSON.stringify(state)}\n`, { mode: 0o600 })
    renameSync(temp, file)
  } catch {
    // The limits still hold in memory; losing the file only loses them across a restart.
    try {
      rmSync(temp, { force: true })
    } catch {
      // Nothing more to do.
    }
  }
}

/**
 * The scraper's and Tavily's limits for one server process, restored from `file` when it exists and
 * saved there on every change. Without a `file` they live in memory only.
 */
export function createSearchLimits(options: {
  readonly file?: string
  readonly clock?: WebClock
}): SearchLimits {
  const clock = options.clock ?? systemWebClock
  const now = clock.now()
  const saved = readFileState(options.file)
  // A file edited to say "blocked for a century" must not lock search for good.
  let browser: BrowserLimits | undefined =
    saved.browser === undefined
      ? undefined
      : {
          ...saved.browser,
          blockedUntil: Math.min(saved.browser.blockedUntil, now + CHALLENGE_BACKOFF_MS),
        }
  let tavily = Math.min(saved.tavily?.coolUntil ?? 0, now + KEYLESS_COOLDOWN_MS)
  const persist = (): void => {
    if (options.file === undefined) return
    writeFileState(options.file, {
      ...(browser === undefined
        ? {}
        : {
            browser: {
              blockedUntil: browser.blockedUntil,
              windowStartedAt: browser.windowStartedAt,
              count: browser.count,
            },
          }),
      ...(tavily === 0 ? {} : { tavily: { coolUntil: tavily } }),
    })
  }
  return {
    browser: {
      get: () => browser,
      set(next) {
        browser = next
        persist()
      },
    },
    tavilyCoolUntil: {
      get: () => tavily,
      set(next) {
        tavily = next
        persist()
      },
    },
  }
}
