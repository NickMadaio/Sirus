import type { EnvAssign, SimpleCommand, Word } from './types.js'

export const ENV_ASSIGNMENT = /^([A-Za-z_][A-Za-z0-9_]*)\+?=([\s\S]*)$/

/** Shells whose `-c` string, here-document or here-string is parsed as a script. */
export const SHELLS: ReadonlySet<string> = new Set([
  'sh',
  'bash',
  'zsh',
  'dash',
  'ksh',
  'ash',
  'fish',
  'csh',
  'tcsh',
])

interface WrapperSpec {
  /** Options that take the next word as their value. */
  readonly valueFlags: readonly string[]
  /** Positional words to skip before the wrapped command (`timeout 5 cmd`). */
  readonly positionals?: number
  readonly assignments?: boolean
}

const WRAPPERS: Readonly<Record<string, WrapperSpec>> = {
  sudo: {
    valueFlags: ['-u', '-g', '-h', '-p', '-C', '-D', '-R', '-T', '-r', '-t', '-U'],
    assignments: true,
  },
  doas: { valueFlags: ['-u', '-C'] },
  env: { valueFlags: ['-u', '-C', '-P'], assignments: true },
  nice: { valueFlags: ['-n'] },
  nohup: { valueFlags: [] },
  time: { valueFlags: ['-f', '-o'] },
  command: { valueFlags: [] },
  builtin: { valueFlags: [] },
  exec: { valueFlags: ['-a'] },
  timeout: { valueFlags: ['-s', '-k', '--signal', '--kill-after'], positionals: 1 },
  gtimeout: { valueFlags: ['-s', '-k', '--signal', '--kill-after'], positionals: 1 },
  stdbuf: { valueFlags: ['-i', '-o', '-e'] },
  caffeinate: { valueFlags: ['-t', '-w'] },
  setsid: { valueFlags: [] },
  ionice: { valueFlags: ['-c', '-n', '-p'] },
  watch: { valueFlags: ['-n', '-d'] },
  arch: { valueFlags: [] },
  unbuffer: { valueFlags: [] },
  xargs: {
    valueFlags: ['-n', '-I', '-P', '-L', '-s', '-E', '-d', '-a', '-J', '-R', '-S'],
  },
}

export function baseName(text: string): string {
  const slash = text.lastIndexOf('/')
  return slash >= 0 && slash < text.length - 1 ? text.slice(slash + 1) : text
}

export function isWrapperName(name: string): boolean {
  return name in WRAPPERS
}

export interface PeelResult {
  readonly argv: readonly Word[]
  readonly env: readonly EnvAssign[]
  /** For `env -S 'string'`: the string to parse before the remaining words. */
  readonly splitString: string | undefined
}

function envAssignment(word: Word): EnvAssign | undefined {
  const match = ENV_ASSIGNMENT.exec(word.text)
  if (!match) return undefined
  const value: Word = { text: match[2] ?? '', dynamic: word.dynamic, subs: word.subs }
  return { name: match[1] ?? '', value }
}

function isLookup(name: string, rest: readonly Word[]): boolean {
  return name === 'command' && rest.some((word) => /^-[a-zA-Z]*[vV]/.test(word.text))
}

/** Skip a wrapper's own options and return what it would run, or undefined if nothing. */
export function peelWrapper(command: SimpleCommand, name: string): PeelResult | undefined {
  const spec = WRAPPERS[name]
  if (spec === undefined) return undefined
  const args = command.argv.slice(1)
  if (isLookup(name, args)) return undefined
  const env: EnvAssign[] = []
  let splitString: string | undefined
  let i = 0
  while (i < args.length) {
    const text = args[i]?.text ?? ''
    if (text === '--') {
      i += 1
      break
    }
    const word = args[i]
    const assign = spec.assignments === true && word ? envAssignment(word) : undefined
    if (assign) {
      env.push(assign)
      i += 1
    } else if (name === 'env' && text === '-S') {
      splitString = args[i + 1]?.text
      i += 2
    } else if (text.startsWith('-') && text.length > 1) {
      i += spec.valueFlags.includes(text) ? 2 : 1
    } else break
  }
  i += spec.positionals ?? 0
  const rest = args.slice(i)
  if (rest.length === 0 && splitString === undefined) return undefined
  return { argv: rest, env, splitString }
}
