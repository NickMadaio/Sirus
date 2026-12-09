import { Command, CommanderError } from 'commander'
import { readCliVersion } from './version.js'

export interface CliIo {
  readonly stdout: (text: string) => void
  readonly stderr: (text: string) => void
}

function buildProgram(io: CliIo): Command {
  return new Command()
    .name('sirus')
    .description('Give your local models real tools.')
    .version(readCliVersion(), '-V, --version', 'print the SIRUS version')
    .helpOption('-h, --help', 'show this help')
    .configureOutput({ writeOut: io.stdout, writeErr: io.stderr })
    .exitOverride()
}

/** Run the CLI and return the process exit code. Never throws for user errors. */
export async function run(argv: readonly string[], io: CliIo): Promise<number> {
  const program = buildProgram(io)
  if (argv.length === 0) {
    io.stdout(program.helpInformation())
    return 0
  }
  try {
    await program.parseAsync(argv, { from: 'user' })
    return 0
  } catch (error) {
    if (error instanceof CommanderError) return error.exitCode
    throw error
  }
}
