import { classifyCommand } from './commands/classify-command.js'
import { commandName, type CommandContext } from './commands/args.js'
import type { Env } from './expand.js'
import { expandWord } from './expand.js'
import {
  pipelineFindings,
  downloadThenRunFindings,
  substitutionFindings,
  type Analyzed,
} from './pipeline.js'
import { parseShell } from './shell/parse.js'
import type { ParsedShell, SimpleCommand } from './shell/types.js'
import { confirmFinding, denyFinding, mergeFindings, type Finding, type Part } from './risk.js'
import { ENV_ASSIGNMENT } from './shell/wrappers.js'

export interface ShellAssessment {
  readonly parsed: ParsedShell
  /** One part per command that would run, plus parts for whole-line findings. */
  readonly parts: readonly Part[]
}

const ASSIGNING_BUILTINS = new Set(['export', 'declare', 'typeset', 'local', 'readonly'])
/** SIRUS keeps the user's search keys in the OS keychain under this service; no command may name it. */
const KEYCHAIN_SERVICE = /app\.sirus\.desktop/i
const FORK_BOMBS = [/:\s*\(\s*\)\s*\{[^}]*:\s*\|\s*:/, /(\w+)\s*\(\)\s*\{[^}]*\b\1\b\s*\|\s*\1\b/]

/** The environment after this command: plain `A=/` lines and `export A=/` set variables. */
function updateEnv(env: Env, command: SimpleCommand): Env {
  const head = command.argv[0]?.text ?? ''
  const fromWords =
    command.argv.length === 0
      ? command.env
      : ASSIGNING_BUILTINS.has(head)
        ? command.argv.flatMap((word) => {
            const match = ENV_ASSIGNMENT.exec(word.text)
            return match ? [{ name: match[1] ?? '', value: { ...word, text: match[2] ?? '' } }] : []
          })
        : []
  const assigned = fromWords.map((assign) => {
    const value = assign.value.dynamic ? undefined : expandWord(assign.value, env)
    return [assign.name, value && !value.unresolved ? value.text : undefined] as const
  })
  return assigned.length === 0 ? env : { ...env, ...Object.fromEntries(assigned) }
}

/** Where later commands run after `cd`. Anything it cannot work out becomes `/`, the worst case. */
function nextCwd(ctx: CommandContext, command: SimpleCommand, name: string): string {
  if (name === 'popd') return '/'
  if (name !== 'cd' && name !== 'pushd') return ctx.cwd
  const target = command.argv.slice(1).find((word) => !/^-./.test(word.text))
  if (target === undefined) return ctx.env.HOME ?? '/'
  const located = ctx.paths.locate(target.text, ctx.cwd, ctx.env)[0]
  return located === undefined || located.unresolved || target.text === '-' ? '/' : located.lexical
}

/** A command that expands `$(cat ~/.ssh/id_rsa)` carries that secret in its own text. */
function inheritSensitivity(items: readonly Analyzed[]): readonly Analyzed[] {
  const byCommand = new Map(items.map((item) => [item.command, item] as const))
  return items.map((item) => {
    const carries = item.command.subs.some((sub) => byCommand.get(sub)?.part.sensitive === true)
    return carries && !item.part.sensitive
      ? { ...item, part: { ...item.part, sensitive: true } }
      : item
  })
}

function analyze(parsed: ParsedShell, base: CommandContext): readonly Analyzed[] {
  let ctx = base
  const items = parsed.commands.map((command) => {
    const part = classifyCommand(command, ctx)
    const analyzed: Analyzed = { command, part, name: commandName(command, ctx.env), ctx }
    ctx = { ...ctx, env: updateEnv(ctx.env, command), cwd: nextCwd(ctx, command, analyzed.name) }
    return analyzed
  })
  return inheritSensitivity(items)
}

function wholeLineFindings(source: string, parsed: ParsedShell): readonly Part[] {
  const parts: Part[] = []
  if (FORK_BOMBS.some((pattern) => pattern.test(source))) {
    parts.push(
      withText(denyFinding('Blocked: this is a fork bomb, which freezes the computer'), source),
    )
  }
  if (KEYCHAIN_SERVICE.test(source)) {
    parts.push(
      withText(denyFinding("Blocked: this reaches for SIRUS's own keychain entries"), source),
    )
  }
  if (parsed.unparseable) {
    const why = parsed.problems.join('; ')
    parts.push(
      withText(
        confirmFinding(`SIRUS could not fully read this command (${why})`, { liftable: false }),
        source,
      ),
    )
  }
  return parts
}

const withText = (finding: Finding, text: string): Part => ({
  ...finding,
  text: text.length > 200 ? `${text.slice(0, 200)}...` : text,
  paths: [],
})

function applyExtras(
  items: readonly Analyzed[],
  extras: readonly ReadonlyMap<number, Finding>[],
): readonly Part[] {
  return items.map((item, index) => {
    const added = extras.flatMap((map) => {
      const finding = map.get(index)
      return finding ? [finding] : []
    })
    if (added.length === 0) return item.part
    const merged = mergeFindings([item.part, ...added])
    return { ...merged, text: item.part.text, paths: item.part.paths }
  })
}

/** Parse a shell command line and classify everything that would run. */
export function classifyShell(source: string, ctx: CommandContext): ShellAssessment {
  const parsed = parseShell(source)
  const items = analyze(parsed, ctx)
  const parts = applyExtras(items, [
    pipelineFindings(items),
    substitutionFindings(items),
    downloadThenRunFindings(items),
  ])
  return { parsed, parts: [...parts, ...wholeLineFindings(source, parsed)] }
}
