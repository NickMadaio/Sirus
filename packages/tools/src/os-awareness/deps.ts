import { SirusError, toolError, type Clock, type ToolResult } from '@sirus/contracts'
import type { ExecFn } from '@sirus/platform'

/** The app in front, as the OS reports it. */
export interface FrontAppInfo {
  readonly name: string
  readonly bundleId: string | undefined
}

/** What the read-only OS awareness tools need. Nothing here is global, so tests pass fakes. */
export interface OsAwarenessDeps {
  readonly exec: ExecFn
  readonly platform: NodeJS.Platform
  readonly homeDir: string
  readonly clock: Clock
  /** The folders `find_files` searches. The home folder when absent; the project's folders when confined. */
  readonly searchRoots?: readonly string[]
  /** SIRUS's data folder, which `find_files` never lists. */
  readonly dataDir?: string
  /** The IANA time zone to report. Default: the process's own. */
  readonly timeZone?: string
  /**
   * The front window's title, or undefined. Given only when the computer helper is available;
   * it is responsible for the deny list. Without it `front_app` names the app only.
   */
  readonly windowTitle?: (app: FrontAppInfo, signal?: AbortSignal) => Promise<string | undefined>
}

/** Every command here is short and local; a hung one is cut off. */
export const COMMAND_TIMEOUT_MS = 4000

export const NOT_AVAILABLE_MESSAGE =
  'This is not available on this system yet (macOS only for now).'

/** The result on a system these tools do not support. A result, never a throw. */
export function notAvailable(): ToolResult<never> {
  return toolError('unsupported', NOT_AVAILABLE_MESSAGE)
}

export interface Ran {
  readonly stdout: string
  readonly stderr: string
  readonly code: number | null
}

/** Run a program (no shell) with a short timeout. Failures become a `SirusError` with the program named. */
export async function runCommand(
  deps: OsAwarenessDeps,
  command: string,
  args: readonly string[],
  signal?: AbortSignal,
): Promise<Ran> {
  try {
    const result = await deps.exec(command, args, {
      timeoutMs: COMMAND_TIMEOUT_MS,
      ...(signal === undefined ? {} : { signal }),
    })
    return { stdout: result.stdout, stderr: result.stderr, code: result.code }
  } catch (error) {
    if (error instanceof SirusError) throw error
    const detail = error instanceof Error ? error.message : String(error)
    throw new SirusError('tool_failed', `${command} failed: ${detail}`)
  }
}

/** Like `runCommand`, but a non-zero exit is a failure too. */
export async function runChecked(
  deps: OsAwarenessDeps,
  command: string,
  args: readonly string[],
  signal?: AbortSignal,
): Promise<string> {
  const ran = await runCommand(deps, command, args, signal)
  if (ran.code !== 0) {
    const why = ran.stderr.trim().slice(0, 200)
    throw new SirusError(
      'tool_failed',
      `${command} exited with ${String(ran.code)}${why === '' ? '' : `: ${why}`}`,
    )
  }
  return ran.stdout
}

/** A failure as a tool error result. */
export function failed(action: string, error: unknown): ToolResult<never> {
  if (error instanceof SirusError) {
    return toolError(error.code, `Could not ${action}: ${error.message}`)
  }
  const detail = error instanceof Error ? error.message : String(error)
  return toolError('tool_failed', `Could not ${action}: ${detail}`)
}

/** One line of text with control characters and long runs removed, for names from the system. */
export function oneLine(text: string, max = 120): string {
  const flat = text
    .replace(/[\p{Cc}\p{Cf}]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat
}
