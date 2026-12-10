export type OsName = 'darwin' | 'win32' | 'linux'

export interface OsInfo {
  readonly platform: NodeJS.Platform
  readonly homeDir: string
}

export type Env = Readonly<Record<string, string | undefined>>

export interface ExecOptions {
  /** Written to the process's stdin, then stdin is closed. */
  readonly input?: string
  readonly cwd?: string
  /** Added to the process environment for this one run (the whole environment when `inheritEnv` is false). */
  readonly env?: Readonly<Record<string, string>>
  /** False runs the program with only `env`, none of the parent's variables. Defaults to true. */
  readonly inheritEnv?: boolean
  /** Kill the process after this long. Defaults to 10 seconds. */
  readonly timeoutMs?: number
  readonly signal?: AbortSignal
}

export interface ExecResult {
  /** `null` when the process was killed by a signal. */
  readonly code: number | null
  readonly stdout: string
  readonly stderr: string
}

/**
 * Run a program with arguments (no shell). Rejects with a `SirusError`: `unsupported` when the
 * program is missing, `timeout` or `cancelled` when stopped. A non-zero exit still resolves.
 */
export type ExecFn = (
  command: string,
  args: readonly string[],
  options?: ExecOptions,
) => Promise<ExecResult>

export interface Clipboard {
  read(): Promise<string>
  write(text: string): Promise<void>
}

export interface Platform {
  readonly os: OsInfo
  readonly env: Env
  readonly exec: ExecFn
  /** SIRUS's data folder on this OS (`SIRUS_HOME` overrides it). */
  appDataDir(): string
  readonly clipboard: Clipboard
  /** Open a file or folder with the default app. */
  openPath(path: string): Promise<void>
}

export interface PlatformOptions {
  readonly os?: OsInfo
  readonly env?: Env
  readonly exec?: ExecFn
}
