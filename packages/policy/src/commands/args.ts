import { expandWord, type Env } from '../expand.js'
import type { PathPolicy } from '../paths.js'
import type { SimpleCommand } from '../shell/types.js'
import { baseName } from '../shell/wrappers.js'

export interface ParsedArgs {
  /** Command name: the basename of argv[0], lower-cased. */
  readonly name: string
  /** Arguments after the name, expanded where possible. */
  readonly args: readonly string[]
  /** Arguments that are not flags, as written (not expanded). */
  readonly operands: readonly string[]
  /** Short flag letters and long flag names, without dashes. */
  readonly flags: ReadonlySet<string>
  /** Some argument could not be resolved (a variable or substitution). */
  readonly unresolved: boolean
  /** The real operands come from stdin or `find`, so they are not visible. */
  readonly implicit: boolean
}

export interface CommandContext {
  readonly cwd: string
  readonly env: Env
  readonly paths: PathPolicy
  readonly sudoTier: 'deny' | 'confirm'
}

export interface HandlerInput {
  readonly cmd: SimpleCommand
  readonly parsed: ParsedArgs
  readonly ctx: CommandContext
}

export function commandName(command: SimpleCommand, env: Env): string {
  const head = command.argv[0]
  return head === undefined ? '' : baseName(expandWord(head, env).text).toLowerCase()
}

export function parseArgs(command: SimpleCommand, env: Env): ParsedArgs {
  const rest = command.argv.slice(1)
  const flags = new Set<string>()
  const operands: string[] = []
  let flagsEnded = false
  for (const word of rest) {
    const text = word.text
    if (flagsEnded || !/^-./.test(text)) operands.push(text)
    else if (text === '--') flagsEnded = true
    else if (text.startsWith('--')) flags.add(text.slice(2).split('=')[0] ?? '')
    else for (const letter of text.slice(1)) flags.add(letter)
  }
  const expanded = rest.map((word) => expandWord(word, env))
  return {
    name: commandName(command, env),
    args: expanded.map((e) => e.text),
    operands,
    flags,
    unresolved: expanded.some((e) => e.unresolved),
    implicit: command.implicitArgs,
  }
}

/** The word after a flag (`-o file`), or the attached form (`--output=file`). */
export function valueOf(args: readonly string[], ...names: readonly string[]): string | undefined {
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i] ?? ''
    for (const name of names) {
      if (arg === name) return args[i + 1]
      if (name.startsWith('--') && arg.startsWith(`${name}=`)) return arg.slice(name.length + 1)
    }
  }
  return undefined
}

export function hasAny(parsed: ParsedArgs, ...flags: readonly string[]): boolean {
  return flags.some((flag) => parsed.flags.has(flag))
}
