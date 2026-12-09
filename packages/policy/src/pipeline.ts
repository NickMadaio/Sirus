import { hasAny, parseArgs, type CommandContext } from './commands/args.js'
import { downloadedFiles, FETCH_COMMANDS, NETWORK_COMMANDS } from './commands/network.js'
import { isInterpreter } from './commands/packages.js'
import { denyFinding, confirmFinding, type Finding, type Part } from './risk.js'
import { baseName, SHELLS } from './shell/wrappers.js'
import type { SimpleCommand } from './shell/types.js'

/** One classified command, with the name it was run under. */
export interface Analyzed {
  readonly command: SimpleCommand
  readonly part: Part
  readonly name: string
  readonly ctx: CommandContext
}

const DECODERS = new Set(['zcat', 'gzcat', 'bzcat', 'xzcat', 'uncompress', 'gunzip', 'bunzip2'])

function isDecoder(item: Analyzed): boolean {
  const parsed = parseArgs(item.command, item.ctx.env)
  if (DECODERS.has(item.name)) return true
  if (item.name === 'base64') return hasAny(parsed, 'd', 'D', 'decode')
  if (item.name === 'xxd') return hasAny(parsed, 'r')
  if (item.name === 'openssl') return parsed.args.includes('-d') || parsed.args.includes('-a')
  return false
}

const isFetch = (item: Analyzed): boolean => FETCH_COMMANDS.has(item.name)
const isShellLike = (name: string): boolean => SHELLS.has(name) || isInterpreter(name)

/** True when the command would read its program from stdin (`sh`, `python -`, `bash -s`). */
function readsCodeFromStdin(item: Analyzed): boolean {
  if (!isShellLike(item.name) || item.command.implicitArgs) return false
  const parsed = parseArgs(item.command, item.ctx.env)
  if (hasAny(parsed, 'c', 'e', 'E', 'm', 'eval', 'command')) return false
  return parsed.operands.length === 0 || parsed.operands.includes('-') || hasAny(parsed, 's')
}

const upstreamOf = (group: readonly Analyzed[], sink: Analyzed): readonly Analyzed[] =>
  group.filter((item) => item.command.pipePos < sink.command.pipePos)

function sinkFinding(sink: Analyzed, upstream: readonly Analyzed[]): Finding | undefined {
  if (readsCodeFromStdin(sink)) {
    if (upstream.some(isFetch)) {
      return denyFinding('Blocked: this downloads something from the network and runs it as code')
    }
    if (upstream.some(isDecoder)) {
      return denyFinding('Blocked: this decodes hidden text and runs it as code')
    }
    return confirmFinding('Runs text piped in as code', { liftable: false })
  }
  if (NETWORK_COMMANDS.has(sink.name) && upstream.some((item) => item.part.sensitive)) {
    return denyFinding('Blocked: this would send secrets or protected files over the network', {
      network: true,
    })
  }
  return undefined
}

/** Findings that only show up when commands are read together: `curl | sh`, `cat key | curl`. */
export function pipelineFindings(items: readonly Analyzed[]): ReadonlyMap<number, Finding> {
  const found = new Map<number, Finding>()
  items.forEach((sink, index) => {
    if (sink.command.pipePos === 0) return
    const group = items.filter((item) => item.command.pipeline === sink.command.pipeline)
    const finding = sinkFinding(sink, upstreamOf(group, sink))
    if (finding) found.set(index, finding)
  })
  return found
}

const CODE_RUNNERS = new Set(['eval', 'source', '.'])

/** `eval "$(curl x)"`, `bash <(curl x)`, `curl -d "$(cat ~/.ssh/id_rsa)" host`. */
export function substitutionFindings(items: readonly Analyzed[]): ReadonlyMap<number, Finding> {
  const byCommand = new Map(items.map((item) => [item.command, item] as const))
  const found = new Map<number, Finding>()
  items.forEach((item, index) => {
    const subs = item.command.subs.map((sub) => byCommand.get(sub)).filter((s) => s !== undefined)
    const runsCode = CODE_RUNNERS.has(item.name) || isShellLike(item.name)
    if (runsCode && subs.some(isFetch)) {
      found.set(index, denyFinding('Blocked: this runs code downloaded from the network'))
    } else if (NETWORK_COMMANDS.has(item.name) && subs.some((s) => s.part.sensitive)) {
      found.set(
        index,
        denyFinding('Blocked: this would send secrets over the network', { network: true }),
      )
    }
  })
  return found
}

function executedName(item: Analyzed): string | undefined {
  const head = item.command.argv[0]?.text ?? ''
  if (/^\.{0,2}\//.test(head)) return baseName(head)
  if (CODE_RUNNERS.has(item.name) || isShellLike(item.name)) {
    const operand = parseArgs(item.command, item.ctx.env).operands[0]
    return operand === undefined ? undefined : baseName(operand)
  }
  return undefined
}

function downloadsOf(item: Analyzed): readonly string[] {
  if (!isFetch(item)) return []
  const parsed = parseArgs(item.command, item.ctx.env)
  const redirected = item.command.redirects
    .filter((r) => r.op === '>' || r.op === '>>')
    .map((r) => baseName(r.target.text))
  return [...downloadedFiles(item.name, parsed.args), ...redirected].map(baseName)
}

/** `curl -o x URL; sh x`: running a file that an earlier command in the line downloaded. */
export function downloadThenRunFindings(items: readonly Analyzed[]): ReadonlyMap<number, Finding> {
  const found = new Map<number, Finding>()
  const downloaded = new Set<string>()
  items.forEach((item, index) => {
    const target = executedName(item)
    if (target !== undefined && downloaded.has(target)) {
      found.set(
        index,
        denyFinding(`Blocked: this runs ${target}, which the same command line just downloaded`),
      )
    }
    for (const name of downloadsOf(item)) downloaded.add(name)
  })
  return found
}
