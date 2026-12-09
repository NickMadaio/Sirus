import { z } from 'zod'
import { SirusError, isSirusError } from '@sirus/contracts'
import { isHttpUrl } from './url.js'
import type { ExecFn, SearchProvider, SearchResult, TimeRange } from './types.js'

/** The ddgs search can take a while on a cold uv cache (about 34 MB of wheels on first run). */
export const DDGS_TIMEOUT_MS = 20_000

const TIME_LIMIT: Readonly<Record<TimeRange, string>> = {
  day: 'd',
  week: 'w',
  month: 'm',
  year: 'y',
}

/** Reads `{query, limit, timelimit}` as JSON on stdin; prints a JSON list, or `{"error": ...}`. */
export const DDGS_SCRIPT = [
  'import json, sys',
  'try:',
  '    from ddgs import DDGS',
  '    req = json.loads(sys.stdin.read())',
  '    rows = DDGS().text(req["query"], max_results=req["limit"], timelimit=req.get("timelimit"))',
  '    print(json.dumps([{"title": r.get("title", ""), "href": r.get("href", ""), "body": r.get("body", "")} for r in rows]))',
  'except Exception as e:',
  '    print(json.dumps({"error": type(e).__name__ + ": " + str(e)[:200]}))',
].join('\n')

const RowsSchema = z.array(
  z.object({ title: z.string().optional(), href: z.string(), body: z.string().optional() }),
)
const ErrorSchema = z.object({ error: z.string() })

/** The ddgs release the sidecar installs. Pinned so a new upstream release cannot change what runs. */
export const DDGS_VERSION = '9.16.1'

/** A uv to run: SIRUS's own downloaded copy, with its cache and Python kept in the data folder. */
export interface UvRunner {
  readonly command: string
  readonly env: Readonly<Record<string, string>>
}

export interface DdgsOptions {
  readonly exec: ExecFn
  /** SIRUS's managed uv, found at search time. Without one the `uv` on PATH is tried. */
  readonly managedUv?: () => UvRunner | undefined
}

function parseOutput(stdout: string): readonly SearchResult[] {
  let json: unknown
  try {
    json = JSON.parse(stdout.trim().split('\n').at(-1) ?? '')
  } catch {
    throw new SirusError('provider_unreachable', 'ddgs printed output that is not JSON.')
  }
  const failure = ErrorSchema.safeParse(json)
  if (failure.success) {
    throw new SirusError('provider_unreachable', `ddgs failed: ${failure.data.error}`)
  }
  const rows = RowsSchema.safeParse(json)
  if (!rows.success)
    throw new SirusError('provider_unreachable', 'ddgs output had an unexpected shape.')
  // Some backends return relative redirect links (/go/v1/...); they are not pages we can read.
  return rows.data
    .filter((row) => isHttpUrl(row.href))
    .map((row) => ({
      title: row.title === undefined || row.title === '' ? row.href : row.title,
      url: row.href,
      snippet: row.body ?? '',
      engine: 'ddgs',
    }))
}

async function runUv(
  options: DdgsOptions,
  args: readonly string[],
  input: string | undefined,
  signal: AbortSignal | undefined,
): ReturnType<ExecFn> {
  const managed = options.managedUv?.()
  try {
    return await options.exec(managed?.command ?? 'uv', args, {
      timeoutMs: DDGS_TIMEOUT_MS,
      ...(managed === undefined ? {} : { env: managed.env }),
      ...(input === undefined ? {} : { input }),
      ...(signal === undefined ? {} : { signal }),
    })
  } catch (error) {
    if (isSirusError(error) && error.code === 'unsupported') {
      throw new SirusError(
        'unsupported',
        'The local search tools run through uv, which is not installed. Install the local search tools in Settings.',
        { cause: error },
      )
    }
    throw error
  }
}

/**
 * Keyless search through the optional `ddgs` Python sidecar, run with `uv run --with ddgs==<pin>`.
 * ddgs scrapes search engines whose terms often forbid it; this is an opt-in, user-side, low-volume tier.
 */
export function createDdgsProvider(options: DdgsOptions): SearchProvider {
  return {
    id: 'ddgs',
    async search(query, { limit, timeRange, signal }) {
      const request = JSON.stringify({
        query,
        limit,
        timelimit: timeRange === undefined ? null : TIME_LIMIT[timeRange],
      })
      const args = [
        'run',
        '--quiet',
        '--no-project',
        '--with',
        `ddgs==${DDGS_VERSION}`,
        'python',
        '-c',
        DDGS_SCRIPT,
      ]
      const result = await runUv(options, args, request, signal)
      if (result.code !== 0 && result.stdout.trim() === '') {
        const tail = result.stderr.trim().split('\n').at(-1) ?? 'no output'
        throw new SirusError('provider_unreachable', `ddgs exited with ${result.code}: ${tail}`)
      }
      return parseOutput(result.stdout)
    },
  }
}

/** The ddgs provider when `uv` runs here, otherwise undefined. */
export async function detectDdgs(options: DdgsOptions): Promise<SearchProvider | undefined> {
  const managed = options.managedUv?.()
  try {
    const result = await options.exec(managed?.command ?? 'uv', ['--version'], {
      timeoutMs: 5000,
      ...(managed === undefined ? {} : { env: managed.env }),
    })
    return result.code === 0 ? createDdgsProvider(options) : undefined
  } catch {
    return undefined
  }
}
