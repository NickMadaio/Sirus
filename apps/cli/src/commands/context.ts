import { CliFailure } from '../cli-failure.js'
import { resolveRuntime, type RuntimeConfig } from '../config.js'
import type { CliEnv } from '../env.js'
import type { CliIo } from '../io.js'
import { resolveDataDirs, type DataDirs } from '../paths.js'
import { colorEnabled } from '../render/style.js'
import { toSirusError, type ModelInfo, type ModelProvider } from '@sirus/contracts'

/** The options every command shares. */
export interface GlobalOptions {
  readonly runtime?: string | undefined
  readonly baseUrl?: string | undefined
  /** False when `--no-color` was given. */
  readonly color?: boolean | undefined
}

export interface CommandContext {
  readonly io: CliIo
  readonly env: CliEnv
  readonly dirs: DataDirs
  readonly runtime: RuntimeConfig
  readonly provider: ModelProvider
  readonly color: boolean
}

export function buildContext(io: CliIo, env: CliEnv, globals: GlobalOptions): CommandContext {
  const runtime = resolveRuntime(globals, env.vars)
  return {
    io,
    env,
    dirs: resolveDataDirs(env),
    runtime,
    provider: env.createProvider(runtime, env.fetch),
    color: colorEnabled({
      noColorFlag: globals.color === false,
      vars: env.vars,
      isTty: env.isTty,
    }),
  }
}

/** Find an installed model by exact name, or fail with the names that are installed. */
export function findModel(roster: readonly ModelInfo[], name: string): ModelInfo {
  const found = roster.find((model) => model.name === name)
  if (found !== undefined) return found
  const installed = roster.map((model) => model.name).join(', ')
  throw new CliFailure(
    `Model "${name}" is not installed.${installed === '' ? '' : ` Installed: ${installed}`}`,
  )
}

/** Turn a runtime failure into a message that says what to check. */
export function explainRuntimeError(error: unknown, runtime: RuntimeConfig): never {
  if (error instanceof CliFailure) throw error
  const failure = toSirusError(error)
  if (failure.code === 'provider_unreachable') {
    throw new CliFailure(
      `Could not reach the ${runtime.kind} runtime at ${runtime.baseUrl}: ${failure.message}`,
    )
  }
  throw new CliFailure(failure.message)
}
