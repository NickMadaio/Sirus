import { Command, CommanderError } from 'commander'
import { CliFailure } from './cli-failure.js'
import type { CliEnv } from './env.js'
import type { CliIo } from './io.js'
import { registerCommands, type ExitSlot } from './register.js'
import { readCliVersion } from './version.js'

export type { CliIo } from './io.js'

function buildProgram(io: CliIo, makeEnv: () => CliEnv, exit: ExitSlot): Command {
  const program = new Command()
    .name('sirus')
    .description('Give your local models real tools.')
    .version(readCliVersion(), '-V, --version', 'print the SIRUS version')
    .helpOption('-h, --help', 'show this help')
    .configureOutput({ writeOut: io.stdout, writeErr: io.stderr })
    .exitOverride()
  registerCommands(program, io, makeEnv, exit)
  return program
}

/**
 * Run the CLI and return the process exit code. Never throws for user errors.
 * `makeEnv` builds the machine bindings (stdin, signals, fetch) only when a
 * command needs them, so `--help` and `--version` touch nothing.
 */
export async function run(
  argv: readonly string[],
  io: CliIo,
  makeEnv: () => CliEnv = defaultEnv,
): Promise<number> {
  const exit: ExitSlot = { code: 0 }
  const program = buildProgram(io, makeEnv, exit)
  if (argv.length === 0) {
    io.stdout(program.helpInformation())
    return 0
  }
  try {
    await program.parseAsync(argv, { from: 'user' })
    return exit.code
  } catch (error) {
    if (error instanceof CommanderError) return error.exitCode
    if (error instanceof CliFailure) {
      io.stderr(`sirus: ${error.message}\n`)
      return error.exitCode
    }
    throw error
  }
}

function defaultEnv(): CliEnv {
  throw new CliFailure('internal: no environment was provided')
}
