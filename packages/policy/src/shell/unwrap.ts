import { baseName, isWrapperName, peelWrapper, SHELLS } from './wrappers.js'
import type { SimpleCommand, Word } from './types.js'

export interface UnwrapHooks {
  /** Parse a nested script; the commands come back already unwrapped. */
  parseInner(source: string, wrappers: readonly string[]): readonly SimpleCommand[]
  problem(message: string): void
}

const MAX_WRAPPER_NESTING = 10

function nameOf(command: SimpleCommand): string | undefined {
  const head = command.argv[0]
  return head === undefined || head.dynamic ? undefined : baseName(head.text)
}

function withWrapper(command: SimpleCommand, name: string, patch: Partial<SimpleCommand>) {
  return { ...command, wrappers: [...command.wrappers, name], ...patch }
}

function addEnv(inner: readonly SimpleCommand[], outer: SimpleCommand): readonly SimpleCommand[] {
  return outer.env.length === 0
    ? inner
    : inner.map((command) => ({ ...command, env: [...outer.env, ...command.env] }))
}

/** The script text a shell would run: its `-c` string. Undefined if it is computed or absent. */
function shellScript(command: SimpleCommand): { text: string } | 'dynamic' | undefined {
  const args = command.argv.slice(1)
  let sawC = false
  for (let i = 0; i < args.length; i += 1) {
    const word = args[i]
    if (word === undefined) break
    const text = word.text
    if (text === '--') return sawC ? scriptWord(args[i + 1]) : undefined
    if (!/^[-+]/.test(text) || text.length < 2) return sawC ? scriptWord(word) : undefined
    if (!text.startsWith('--') && text.slice(1).includes('c')) sawC = true
    if (/^[-+]o$|^--(rcfile|init-file)$/.test(text) || (/^-[a-zA-Z]*o$/.test(text) && !sawC)) i += 1
  }
  return undefined
}

function scriptWord(word: Word | undefined): { text: string } | 'dynamic' | undefined {
  if (word === undefined) return undefined
  return word.dynamic ? 'dynamic' : { text: word.text }
}

function stdinScript(command: SimpleCommand): string | undefined {
  for (const redirect of command.redirects) {
    if (redirect.op === '<<' && redirect.heredoc && !redirect.target.dynamic) {
      return redirect.heredoc.body
    }
    if (redirect.op === '<<<' && !redirect.target.dynamic) return redirect.target.text
  }
  return undefined
}

function unwrapShell(
  command: SimpleCommand,
  name: string,
  hooks: UnwrapHooks,
): readonly SimpleCommand[] | undefined {
  const script = shellScript(command)
  if (script === 'dynamic') return undefined
  const source = script?.text ?? (hasNoScriptFile(command) ? stdinScript(command) : undefined)
  if (source === undefined) return undefined
  const label = script ? `${name} -c` : `${name} <<`
  return addEnv(hooks.parseInner(source, [...command.wrappers, label]), command)
}

function hasNoScriptFile(command: SimpleCommand): boolean {
  return command.argv.slice(1).every((word) => /^[-+]/.test(word.text))
}

function unwrapEval(
  command: SimpleCommand,
  hooks: UnwrapHooks,
): readonly SimpleCommand[] | undefined {
  const args = command.argv.slice(1)
  if (args.some((word) => word.dynamic)) return undefined
  const source = args.map((word) => word.text).join(' ')
  return addEnv(hooks.parseInner(source, [...command.wrappers, 'eval']), command)
}

const FIND_EXEC = new Set(['-exec', '-execdir', '-ok', '-okdir'])

function findExecs(command: SimpleCommand): readonly (readonly Word[])[] {
  const found: Word[][] = []
  const args = command.argv
  for (let i = 1; i < args.length; i += 1) {
    if (!FIND_EXEC.has(args[i]?.text ?? '')) continue
    const inner: Word[] = []
    let j = i + 1
    for (
      let word = args[j];
      word !== undefined && word.text !== ';' && word.text !== '+';
      word = args[j]
    ) {
      inner.push(word)
      j += 1
    }
    if (inner.length > 0) found.push(inner)
    i = j
  }
  return found
}

function unwrapFind(command: SimpleCommand, hooks: UnwrapHooks): readonly SimpleCommand[] {
  const inners = findExecs(command).flatMap((argv) =>
    unwrap(
      withWrapper({ ...command, argv, redirects: [] }, 'find -exec', { implicitArgs: true }),
      hooks,
    ),
  )
  return [command, ...inners]
}

/**
 * Peel wrappers (`sudo`, `env`, `xargs`, `bash -c`, `eval`, `find -exec`...) off a command and
 * return the commands that really run. A wrapper with nothing to run stays as it is.
 */
export function unwrap(command: SimpleCommand, hooks: UnwrapHooks): readonly SimpleCommand[] {
  let current = command
  for (let depth = 0; depth < MAX_WRAPPER_NESTING; depth += 1) {
    const name = nameOf(current)
    if (name === undefined) return [current]
    if (SHELLS.has(name)) return unwrapShell(current, name, hooks) ?? [current]
    if (name === 'eval') return unwrapEval(current, hooks) ?? [current]
    if (name === 'find') return unwrapFind(current, hooks)
    if (!isWrapperName(name)) return [current]
    const peeled = peelWrapper(current, name)
    if (peeled === undefined) return [current]
    if (peeled.splitString !== undefined) return unwrapSplit(current, name, peeled, hooks)
    current = next(current, name, peeled)
  }
  hooks.problem('wrappers nested too deeply')
  return [current]
}

function unwrapSplit(
  current: SimpleCommand,
  name: string,
  peeled: { argv: readonly Word[]; splitString?: string | undefined },
  hooks: UnwrapHooks,
): readonly SimpleCommand[] {
  if (peeled.argv.some((word) => word.dynamic)) return [current]
  const tail = peeled.argv.map((word) => word.text).join(' ')
  const source = `${peeled.splitString ?? ''} ${tail}`
  return addEnv(hooks.parseInner(source, [...current.wrappers, name]), current)
}

function next(
  current: SimpleCommand,
  name: string,
  peeled: { argv: readonly Word[]; env: SimpleCommand['env'] },
): SimpleCommand {
  return withWrapper(current, name, {
    argv: peeled.argv,
    env: [...current.env, ...peeled.env],
    implicitArgs: current.implicitArgs || name === 'xargs',
  })
}
