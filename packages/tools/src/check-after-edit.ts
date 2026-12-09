import { dirname, extname, join, resolve } from 'node:path'
import { access } from 'node:fs/promises'
import type { ExecFn } from '@sirus/platform'

export interface CheckReport {
  /** `ok`: passed. `failed`: the checker found a problem. `skipped`: nothing could be run here. */
  readonly status: 'ok' | 'failed' | 'skipped'
  readonly checker: string
  readonly message: string
  /** A command for the loop to run next (type check or the project's tests). */
  readonly suggestedCommands: readonly string[]
}

export interface CheckOptions {
  readonly path: string
  /** The project's test command, passed through as a suggestion. */
  readonly testCommand?: string
  readonly exec: ExecFn
  /** The node binary to use for `--check`; defaults to the current one. */
  readonly nodePath?: string
  readonly signal?: AbortSignal
}

const JS_EXTENSIONS: ReadonlySet<string> = new Set(['.js', '.mjs', '.cjs'])
const TS_EXTENSIONS: ReadonlySet<string> = new Set(['.ts', '.tsx', '.mts', '.cts'])
const MAX_MESSAGE_CHARS = 1_500

async function findTsconfig(from: string): Promise<string | undefined> {
  let dir = dirname(resolve(from))
  for (;;) {
    const candidate = join(dir, 'tsconfig.json')
    if (
      await access(candidate).then(
        () => true,
        () => false,
      )
    )
      return dir
    const parent = dirname(dir)
    if (parent === dir) return undefined
    dir = parent
  }
}

/**
 * A quick check after an edit. `.js`/`.mjs`/`.cjs`: `node --check` (syntax only). `.ts`: no
 * checker runs here; with a tsconfig above the file the report suggests `tsc --noEmit` for the
 * loop to run, without one it says "no checker". Anything else is skipped.
 */
export async function checkAfterEdit(options: CheckOptions): Promise<CheckReport> {
  const extension = extname(options.path).toLowerCase()
  const tests = options.testCommand === undefined ? [] : [options.testCommand]
  if (JS_EXTENSIONS.has(extension)) {
    const result = await options.exec(
      options.nodePath ?? process.execPath,
      ['--check', options.path],
      {
        timeoutMs: 15_000,
        ...(options.signal === undefined ? {} : { signal: options.signal }),
      },
    )
    const ok = result.code === 0
    return {
      status: ok ? 'ok' : 'failed',
      checker: 'node --check',
      message: ok ? 'Syntax OK.' : result.stderr.slice(0, MAX_MESSAGE_CHARS).trim(),
      suggestedCommands: tests,
    }
  }
  if (TS_EXTENSIONS.has(extension)) {
    const project = await findTsconfig(options.path)
    if (project === undefined) {
      return {
        status: 'skipped',
        checker: 'none',
        message: 'no checker (no tsconfig.json found).',
        suggestedCommands: tests,
      }
    }
    return {
      status: 'skipped',
      checker: 'tsc',
      message: 'Type check not run here; run the suggested command.',
      suggestedCommands: [`npx tsc --noEmit -p "${project}"`, ...tests],
    }
  }
  return {
    status: 'skipped',
    checker: 'none',
    message: `no checker for ${extension || 'this file type'}.`,
    suggestedCommands: tests,
  }
}
