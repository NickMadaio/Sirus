import type { Command } from 'commander'
import { chatCommand } from './commands/chat.js'
import { buildContext, type CommandContext, type GlobalOptions } from './commands/context.js'
import { modelsCommand } from './commands/models.js'
import {
  modelsLoadCommand,
  modelsPullCommand,
  modelsUnloadCommand,
} from './commands/models-load.js'
import { probeCommand } from './commands/probe.js'
import { setupCommand } from './commands/setup.js'
import { sessionsListCommand, sessionsShowCommand } from './commands/sessions.js'
import { undoCommand } from './commands/undo.js'
import { traceListCommand, traceShowCommand } from './commands/trace.js'
import type { CliEnv } from './env.js'
import type { CliIo } from './io.js'

/** Records the exit code a command wants; `run` reads it after parsing. */
export interface ExitSlot {
  code: number
}

function contextFor(command: Command, io: CliIo, makeEnv: () => CliEnv): CommandContext {
  return buildContext(io, makeEnv(), command.optsWithGlobals<GlobalOptions>())
}

/** Declare the global options and every command. Each action builds its context lazily. */
export function registerCommands(
  program: Command,
  io: CliIo,
  makeEnv: () => CliEnv,
  exit: ExitSlot,
): void {
  program
    .option('--runtime <kind>', 'model runtime: ollama (default) or openai')
    .option('--base-url <url>', 'runtime URL (default: OLLAMA_HOST or http://127.0.0.1:11434)')
    .option('--no-color', 'plain output without colors')

  program
    .command('models')
    .description('list installed models, what is loaded, and what the probe learned')
    .option('--json', 'machine-readable output')
    .action(async (options: { json?: boolean }, command: Command) => {
      await modelsCommand(contextFor(command, io, makeEnv), options)
    })

  const models = program.commands.find((entry) => entry.name() === 'models')
  models
    ?.command('load')
    .description('load an installed model into memory, if it fits')
    .argument('<model>', 'model name, as listed by "sirus models"')
    .option(
      '--num-ctx <tokens>',
      'context window to load at (default: the tier default for the model)',
    )
    .action(async (model: string, options: { numCtx?: string }, command: Command) => {
      await modelsLoadCommand(contextFor(command, io, makeEnv), model, options)
    })
  models
    ?.command('unload')
    .description('unload a model, only one SIRUS loaded itself (never another app’s)')
    .argument('<model>', 'model name, as listed by "sirus models"')
    .action(async (model: string, _options: unknown, command: Command) => {
      await modelsUnloadCommand(contextFor(command, io, makeEnv), model)
    })
  models
    ?.command('pull')
    .description('download a model')
    .argument('<model>', 'model name, like llama3.2:3b')
    .action(async (model: string, _options: unknown, command: Command) => {
      await modelsPullCommand(contextFor(command, io, makeEnv), model)
    })

  program
    .command('probe')
    .description('measure what a model can do and save its profile')
    .argument('<model>', 'model name, as listed by "sirus models"')
    .option('--num-ctx <tokens>', 'context window to probe at')
    .option('--yes', 'allow a cold load or a context change that reloads the model')
    .action(async (model: string, options: unknown, command: Command) => {
      await probeCommand(contextFor(command, io, makeEnv), model, options)
    })

  program
    .command('chat')
    .description('chat with a model; it can read, edit, run and research when you approve')
    .argument('[prompt]', 'one prompt, then exit; without it, read lines from stdin')
    .option('--model <name>', 'model to use (default: the one model that is loaded)')
    .option('--num-ctx <tokens>', 'context window (default: the loaded one)')
    .option('--skill <skill>', 'auto (default), chat, code, research or computer')
    .option('--workspace <dir>', 'the folder SIRUS may change (default: the current folder)')
    .option('--mode <mode>', 'call mode: native, json, text or chat')
    .option('--demo-tools', 'offer only the harmless demo tools (clock, calculator, echo)')
    .option(
      '--orchestrator',
      'let the router pick the model per request, and offer the delegate tool',
    )
    .option('--computer', 'let SIRUS use apps on this Mac for this session (it asks per app)')
    .option(
      '--screen',
      'let SIRUS read the text in the front window when you ask, for this session (macOS)',
    )
    .option('--yes', 'allow a cold load or a context change that reloads the model')
    .action(async (prompt: string | undefined, options: unknown, command: Command) => {
      exit.code = await chatCommand(contextFor(command, io, makeEnv), prompt, options)
    })

  program
    .command('setup')
    .description('first-run setup: models, brain, search, accounts, permissions')
    .option('--yes', 'take every default without asking')
    .option('--step <name>', 'redo one step: models, brain, search, accounts, permissions or done')
    .action(async (options: unknown, command: Command) => {
      exit.code = await setupCommand(contextFor(command, io, makeEnv), options)
    })

  program
    .command('undo')
    .description('put back the files a turn changed (default: the last turn that changed any)')
    .argument('[turnId]', 'turn id, as shown by "sirus trace list"')
    .action(async (turnId: string | undefined, _options: unknown, command: Command) => {
      await undoCommand(contextFor(command, io, makeEnv), turnId)
    })

  const sessions = program.command('sessions').description('look at saved chats')
  sessions
    .command('list', { isDefault: true })
    .description('list saved chats, newest first')
    .action(async (_options: unknown, command: Command) => {
      await sessionsListCommand(contextFor(command, io, makeEnv))
    })
  sessions
    .command('show')
    .description('replay a saved chat')
    .argument('<id>', 'session id')
    .action(async (id: string, _options: unknown, command: Command) => {
      await sessionsShowCommand(contextFor(command, io, makeEnv), id)
    })

  const trace = program.command('trace').description('look at saved turns')
  trace
    .command('list')
    .description('list saved turns, newest first')
    .option('--limit <n>', 'how many to show', '20')
    .action(async (options: unknown, command: Command) => {
      await traceListCommand(contextFor(command, io, makeEnv), options)
    })
  trace
    .command('show')
    .description('replay a saved turn')
    .argument('<turnId>', 'turn id (or a unique start of one)')
    .action(async (turnId: string, _options: unknown, command: Command) => {
      await traceShowCommand(contextFor(command, io, makeEnv), turnId)
    })
}
