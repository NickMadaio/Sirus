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

/** The ddgs release the sidecar installs (also pinned, with hashes, in `@sirus/search-tools`). */
export const DDGS_VERSION = '9.16.1'

/** The Python the sidecar runs on. SIRUS's own managed copy, never one found on the machine. */
export const DDGS_PYTHON = '3.12'

/** A uv to run: SIRUS's own downloaded copy, with its cache and Python kept in the data folder. */
export interface UvRunner {
  readonly command: string
  /** The whole environment for the run (an allow-list), not additions to the parent's. */
  readonly env: Readonly<Record<string, string>>
  /** An empty folder of SIRUS's own, so nothing in the user's folders can shadow a module or config. */
  readonly cwd: string
  /** The hash-pinned requirements for ddgs and everything it needs. */
  readonly requirementsFile: string
}

export interface DdgsOptions {
  readonly exec: ExecFn
  /** SIRUS's managed uv, read at search time. Without one, ddgs is unavailable (no PATH fallback). */
  readonly managedUv: () => UvRunner | undefined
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

const NOT_INSTALLED =
  'The local search tools run through uv, which is not installed. Install the local search tools in Settings.'

function exactRun(managed: UvRunner, timeoutMs: number) {
  return { timeoutMs, cwd: managed.cwd, env: managed.env, inheritEnv: false } as const
}

/** The isolated run: managed Python only, no user config, no project, hashes checked, `python -I`. */
export function ddgsArgs(managed: UvRunner): readonly string[] {
  return [
    'run',
    '--isolated',
    '--no-config',
    '--managed-python',
    '--python',
    DDGS_PYTHON,
    '--no-project',
    '--quiet',
    '--with-requirements',
    managed.requirementsFile,
    'python',
    '-I',
    '-c',
    DDGS_SCRIPT,
  ]
}

async function runUv(
  options: DdgsOptions,
  input: string,
  signal: AbortSignal | undefined,
): ReturnType<ExecFn> {
  const managed = options.managedUv()
  if (managed === undefined) throw new SirusError('unsupported', NOT_INSTALLED)
  try {
    return await options.exec(managed.command, ddgsArgs(managed), {
      ...exactRun(managed, DDGS_TIMEOUT_MS),
      input,
      ...(signal === undefined ? {} : { signal }),
    })
  } catch (error) {
    if (isSirusError(error) && error.code === 'unsupported') {
      throw new SirusError('unsupported', NOT_INSTALLED, { cause: error })
    }
    throw error
  }
}

/**
 * Keyless search through the optional `ddgs` Python sidecar, run through SIRUS's own uv against a hash-pinned requirements file.
 * ddgs scrapes search engines whose terms often forbid it; this is an opt-in, user-side, low-volume tier.
 */
export function createDdgsProvider(options: DdgsOptions): SearchProvider {
  return {
    id: 'ddgs',
    isAvailable: () => Promise.resolve(options.managedUv() !== undefined),
    async search(query, { limit, timeRange, signal }) {
      const request = JSON.stringify({
        query,
        limit,
        timelimit: timeRange === undefined ? null : TIME_LIMIT[timeRange],
      })
      const result = await runUv(options, request, signal)
      if (result.code !== 0 && result.stdout.trim() === '') {
        const tail = result.stderr.trim().split('\n').at(-1) ?? 'no output'
        throw new SirusError('provider_unreachable', `ddgs exited with ${result.code}: ${tail}`)
      }
      return parseOutput(result.stdout)
    },
  }
}

/** The ddgs provider when SIRUS's managed uv runs here, otherwise undefined. */
export async function detectDdgs(options: DdgsOptions): Promise<SearchProvider | undefined> {
  const managed = options.managedUv()
  if (managed === undefined) return undefined
  try {
    const result = await options.exec(managed.command, ['--version'], exactRun(managed, 5000))
    return result.code === 0 ? createDdgsProvider(options) : undefined
  } catch {
    return undefined
  }
}
