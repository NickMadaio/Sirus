import { expandBraces } from '../expand.js'
import { lex, type LexHooks, type Substitution, type Token } from './lexer.js'
import { unwrap } from './unwrap.js'
import { ENV_ASSIGNMENT } from './wrappers.js'
import type { EnvAssign, ParsedShell, Redirect, SimpleCommand, Word } from './types.js'

export interface ParseOptions {
  /** How deep `-c` strings, `eval` and substitutions may nest. Default 5. */
  readonly maxDepth?: number
  /** Longest input handled; longer text is unparseable. Default 200 000. */
  readonly maxLength?: number
}

interface Shared {
  hasSubstitution: boolean
  hasSubshell: boolean
  readonly problems: string[]
  pipelineCounter: number
  readonly maxDepth: number
}

const PREFIX_KEYWORDS = new Set(['!', '{', 'if', 'then', 'else', 'elif', 'while', 'until', 'do'])
const SKIPPED_COMMANDS = new Set([
  'for',
  'case',
  'select',
  'esac',
  'fi',
  'done',
  '}',
  'function',
  'in',
])
const DEFAULT_MAX_DEPTH = 5
const DEFAULT_MAX_LENGTH = 200_000

const textWord = (text: string): Word => ({ text, dynamic: false, subs: [] })

/** Static output of `echo a b` / `printf` is known; anything else is computed. */
function staticOutput(commands: readonly SimpleCommand[]): string | undefined {
  const only = commands.length === 1 ? commands[0] : undefined
  if (only === undefined || only.redirects.length > 0 || only.env.length > 0) return undefined
  const [head, ...args] = only.argv
  if (head?.text !== 'echo' || args.some((word) => word.dynamic)) return undefined
  const words = args.map((word) => word.text)
  const trimmed = words[0] === '-n' ? words.slice(1) : words
  return trimmed.join(' ')
}

function flatSubs(words: readonly Word[]): readonly SimpleCommand[] {
  return words.flatMap((word) => word.subs)
}

class Builder {
  private words: Word[] = []
  private redirects: Redirect[] = []
  private pending:
    { op: Redirect['op']; fd: number | undefined; heredoc: Redirect['heredoc'] } | undefined
  private pipeline: number
  private pipePos = 0
  private inDoubleBracket = false
  readonly out: SimpleCommand[] = []

  constructor(
    private readonly shared: Shared,
    private readonly depth: number,
    private readonly wrappers: readonly string[],
    private readonly parseInner: (
      source: string,
      wrappers: readonly string[],
    ) => readonly SimpleCommand[],
  ) {
    this.pipeline = shared.pipelineCounter++
  }

  token(token: Token): void {
    if (token.kind === 'word') this.addWord(token.word)
    else if (token.kind === 'redir') this.startRedirect(token)
    else this.control(token.op)
  }

  finish(): void {
    this.flush()
  }

  private addWord(word: Word): void {
    if (this.pending) {
      this.redirects.push({ ...this.pending, target: word })
      this.pending = undefined
      return
    }
    if (this.words.length === 0 && word.text === '[[') this.inDoubleBracket = true
    if (word.text === ']]') this.inDoubleBracket = false
    this.words.push(...this.braceWords(word))
  }

  /** `{a,b}` is several words by the time a command runs. */
  private braceWords(word: Word): readonly Word[] {
    const expanded = expandBraces(word.text)
    if (expanded.length <= 1) return [word]
    if (expanded.length >= 128) this.shared.problems.push('a brace expansion is too large to check')
    return expanded.map((text) => ({ ...word, text }))
  }

  private startRedirect(token: Extract<Token, { kind: 'redir' }>): void {
    if (this.pending) this.shared.problems.push('redirect without a target')
    this.pending = { op: token.op, fd: token.fd, heredoc: token.heredoc }
  }

  private control(op: string): void {
    if (this.inDoubleBracket && ['&&', '||', '(', ')'].includes(op)) {
      this.words.push(textWord(op))
      return
    }
    if (op === '(') this.shared.hasSubshell = true
    this.flush()
    if (op === '|' || op === '|&') this.pipePos += 1
    else {
      this.pipeline = this.shared.pipelineCounter++
      this.pipePos = 0
    }
  }

  private flush(): void {
    if (this.pending) this.shared.problems.push('redirect without a target')
    const words = stripKeywords(this.words)
    const redirects = this.redirects
    this.words = []
    this.redirects = []
    this.pending = undefined
    this.inDoubleBracket = false
    if (words === undefined || (words.length === 0 && redirects.length === 0)) return
    this.emit(words, redirects)
  }

  private emit(words: readonly Word[], redirects: readonly Redirect[]): void {
    const { env, rest } = peelAssignments(words)
    const subs = [...flatSubs(words), ...flatSubs(redirects.map((r) => r.target))]
    const raw: SimpleCommand = {
      argv: rest,
      redirects,
      env,
      wrappers: this.wrappers,
      pipeline: this.pipeline,
      pipePos: this.pipePos,
      implicitArgs: false,
      subs,
    }
    this.out.push(...subs)
    const hooks = {
      parseInner: this.parseInner,
      problem: (message: string) => this.shared.problems.push(message),
    }
    const unwrapped = rest.length === 0 ? [raw] : unwrap(raw, hooks)
    this.out.push(
      ...unwrapped.map((command) => ({
        ...command,
        subs: [...new Set([...subs, ...command.subs])],
      })),
    )
  }
}

function stripKeywords(words: readonly Word[]): readonly Word[] | undefined {
  let rest = words
  while (rest[0] && !rest[0].dynamic && PREFIX_KEYWORDS.has(rest[0].text)) rest = rest.slice(1)
  const head = rest[0]
  if (head && !head.dynamic && SKIPPED_COMMANDS.has(head.text)) return undefined
  return rest
}

function peelAssignments(words: readonly Word[]): {
  env: readonly EnvAssign[]
  rest: readonly Word[]
} {
  const env: EnvAssign[] = []
  let i = 0
  for (; i < words.length; i += 1) {
    const word = words[i]
    if (word === undefined) break
    const match = ENV_ASSIGNMENT.exec(word.text)
    if (!match) break
    env.push({
      name: match[1] ?? '',
      value: { text: match[2] ?? '', dynamic: word.dynamic, subs: word.subs },
    })
  }
  return { env, rest: words.slice(i) }
}

function parseAt(
  source: string,
  depth: number,
  shared: Shared,
  wrappers: readonly string[],
): readonly SimpleCommand[] {
  if (depth > shared.maxDepth) {
    shared.problems.push('nested too deeply to check')
    return []
  }
  const hooks: LexHooks = {
    problem: (message) => shared.problems.push(message),
    substitute: (inner): Substitution => {
      shared.hasSubstitution = true
      const commands = parseAt(inner, depth + 1, shared, wrappers)
      return { staticText: staticOutput(commands), commands }
    },
  }
  const builder = new Builder(shared, depth, wrappers, (inner, chain) =>
    parseAt(inner, depth + 1, shared, chain),
  )
  for (const token of lex(source, hooks)) builder.token(token)
  builder.finish()
  return builder.out
}

/** Parse shell text into the simple commands that would run, with wrappers peeled off. */
export function parseShell(source: string, options: ParseOptions = {}): ParsedShell {
  const shared: Shared = {
    hasSubstitution: false,
    hasSubshell: false,
    problems: [],
    pipelineCounter: 0,
    maxDepth: options.maxDepth ?? DEFAULT_MAX_DEPTH,
  }
  if (source.length > (options.maxLength ?? DEFAULT_MAX_LENGTH)) {
    shared.problems.push('the command is too long to check')
    return finish(shared, [])
  }
  return finish(shared, parseAt(source, 0, shared, []))
}

function finish(shared: Shared, commands: readonly SimpleCommand[]): ParsedShell {
  return {
    commands,
    hasSubstitution: shared.hasSubstitution,
    hasSubshell: shared.hasSubshell,
    unparseable: shared.problems.length > 0,
    problems: [...shared.problems],
  }
}
