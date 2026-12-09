import { decodeAnsiC } from './ansi-c.js'
import { matchBacktick, matchBrace, matchParen, looksArithmetic } from './scan.js'
import { DYNAMIC, type Heredoc, type RedirectOp, type SimpleCommand, type Word } from './types.js'

export type ControlOp = ';' | ';;' | '&&' | '||' | '|' | '|&' | '&' | '\n' | '(' | ')'

export interface WordToken {
  readonly kind: 'word'
  readonly word: Word
}
export interface OpToken {
  readonly kind: 'op'
  readonly op: ControlOp
}
export interface RedirToken {
  readonly kind: 'redir'
  readonly op: RedirectOp
  readonly fd: number | undefined
  readonly heredoc: Heredoc | undefined
}
export type Token = WordToken | OpToken | RedirToken

/** What running a `$( )` or backtick body produced. */
export interface Substitution {
  /** The output when it is certain (`$(echo x)`), else undefined. */
  readonly staticText: string | undefined
  readonly commands: readonly SimpleCommand[]
}

export interface LexHooks {
  substitute(source: string): Substitution
  problem(message: string): void
}

interface PendingHeredoc {
  readonly delimiter: string
  readonly stripTabs: boolean
  readonly heredoc: { body: string; readonly literal: boolean }
  readonly sink: SimpleCommand[]
}

const WORD_BREAK = new Set([' ', '\t', '\r', '\n', ';', '&', '|', '(', ')'])
const ESCAPABLE_IN_DOUBLE = new Set(['$', '`', '"', '\\'])

class Lexer {
  private pos = 0
  private text = ''
  private dynamic = false
  private subs: SimpleCommand[] = []
  private readonly tokens: Token[] = []
  private readonly pending: PendingHeredoc[] = []

  constructor(
    private readonly src: string,
    private readonly hooks: LexHooks,
  ) {}

  run(): readonly Token[] {
    while (this.pos < this.src.length) this.step()
    if (this.pending.length > 0) this.hooks.problem('heredoc is missing its end line')
    return this.tokens
  }

  /** Scan a heredoc or `${...}` body as if it sat inside double quotes; return what it runs. */
  bodySubstitutions(): readonly SimpleCommand[] {
    this.reset()
    this.readDouble(true)
    return this.subs
  }

  private peek(offset = 0): string {
    return this.src.charAt(this.pos + offset)
  }

  private reset(): void {
    this.text = ''
    this.dynamic = false
    this.subs = []
  }

  private step(): void {
    const c = this.peek()
    if (c === ' ' || c === '\t' || c === '\r') this.pos += 1
    else if (c === '\\' && this.peek(1) === '\n') this.pos += 2
    else if (c === '#') this.skipComment()
    else if (c === '\n') this.newline()
    else if (isOperatorStart(c) && !this.isProcessSubstitution()) this.operator()
    else this.wordOrFdRedirect()
  }

  private isProcessSubstitution(): boolean {
    return (this.peek() === '<' || this.peek() === '>') && this.peek(1) === '('
  }

  private skipComment(): void {
    const end = this.src.indexOf('\n', this.pos)
    this.pos = end < 0 ? this.src.length : end
  }

  private newline(): void {
    this.pos += 1
    this.tokens.push({ kind: 'op', op: '\n' })
    for (const heredoc of this.pending.splice(0)) this.readHeredocBody(heredoc)
  }

  private operator(): void {
    const c = this.peek()
    const two = this.src.slice(this.pos, this.pos + 2)
    if (c === '<' || c === '>' || two === '&>') {
      this.redirect(undefined)
      return
    }
    const ops: readonly ControlOp[] = [';;', '&&', '||', '|&']
    const op = ops.find((candidate) => candidate === two) ?? (c as ControlOp)
    this.pos += op.length
    this.tokens.push({ kind: 'op', op })
  }

  private wordOrFdRedirect(): void {
    const word = this.readWord()
    if (word === undefined) {
      this.pos += 1
      return
    }
    const next = this.peek()
    const isFd = /^\d+$/.test(word.text) && (next === '<' || next === '>') && this.peek(1) !== '('
    if (isFd) this.redirect(Number.parseInt(word.text, 10))
    else this.tokens.push({ kind: 'word', word })
  }

  private redirect(fd: number | undefined): void {
    const rest = this.src.slice(this.pos, this.pos + 3)
    const table: readonly (readonly [string, RedirectOp])[] = [
      ['&>>', '&>>'],
      ['<<<', '<<<'],
      ['<<-', '<<'],
      ['<<', '<<'],
      ['<>', '<>'],
      ['<&', '<&'],
      ['&>', '&>'],
      ['>>', '>>'],
      ['>&', '>&'],
      ['>|', '>|'],
      ['<', '<'],
      ['>', '>'],
    ]
    const hit = table.find(([prefix]) => rest.startsWith(prefix))
    const [prefix, op] = hit ?? ['>', '>']
    this.pos += prefix.length
    if (op !== '<<') return void this.tokens.push({ kind: 'redir', op, fd, heredoc: undefined })
    this.heredocOperator(fd, prefix === '<<-')
  }

  private heredocOperator(fd: number | undefined, stripTabs: boolean): void {
    while (this.peek() === ' ' || this.peek() === '\t') this.pos += 1
    const start = this.pos
    const word = this.readWord()
    const literal = /['"\\]/.test(this.src.slice(start, this.pos))
    const heredoc = { body: '', literal }
    this.tokens.push({ kind: 'redir', op: '<<', fd, heredoc })
    const target = word ?? { text: '', dynamic: false, subs: [] }
    this.tokens.push({ kind: 'word', word: target })
    this.pending.push({
      delimiter: target.text,
      stripTabs,
      heredoc,
      sink: target.subs as SimpleCommand[],
    })
  }

  private readHeredocBody(pending: PendingHeredoc): void {
    const lines: string[] = []
    let closed = false
    while (this.pos < this.src.length && !closed) {
      const end = this.src.indexOf('\n', this.pos)
      const stop = end < 0 ? this.src.length : end
      const line = this.src.slice(this.pos, stop)
      this.pos = Math.min(stop + 1, this.src.length)
      closed = (pending.stripTabs ? line.replace(/^\t+/, '') : line) === pending.delimiter
      if (!closed) lines.push(line)
    }
    if (!closed) this.hooks.problem('heredoc is missing its end line')
    pending.heredoc.body = lines.join('\n')
    if (!pending.heredoc.literal && /\$|`/.test(pending.heredoc.body)) {
      const inner = new Lexer(pending.heredoc.body, this.hooks)
      pending.sink.push(...inner.bodySubstitutions())
    }
  }

  private readWord(): Word | undefined {
    this.reset()
    let started = false
    for (;;) {
      const c = this.peek()
      if (c === '' || WORD_BREAK.has(c)) break
      if ((c === '<' || c === '>') && this.peek(1) !== '(') break
      started = true
      this.wordChar(c)
    }
    return started ? { text: this.text, dynamic: this.dynamic, subs: this.subs } : undefined
  }

  private wordChar(c: string): void {
    if (c === '\\') this.escape()
    else if (c === "'") this.readSingle()
    else if (c === '"') {
      this.pos += 1
      this.readDouble(false)
    } else if (c === '$') this.dollar(false)
    else if (c === '`') this.backtick()
    else if (c === '<' || c === '>') this.processSubstitution()
    else {
      this.text += c
      this.pos += 1
    }
  }

  private escape(): void {
    const next = this.peek(1)
    if (next === '\n') this.pos += 2
    else if (next === '') {
      this.text += '\\'
      this.pos += 1
    } else {
      this.text += next
      this.pos += 2
    }
  }

  private readSingle(): void {
    const end = this.src.indexOf("'", this.pos + 1)
    if (end < 0) {
      this.hooks.problem('unclosed single quote')
      this.text += this.src.slice(this.pos + 1)
      this.pos = this.src.length
      return
    }
    this.text += this.src.slice(this.pos + 1, end)
    this.pos = end + 1
  }

  private readDouble(bodyMode: boolean): void {
    for (;;) {
      const c = this.peek()
      if (c === '') {
        if (!bodyMode) this.hooks.problem('unclosed double quote')
        return
      }
      if (c === '"' && !bodyMode) {
        this.pos += 1
        return
      }
      if (c === '\\') this.doubleEscape()
      else if (c === '$') this.dollar(true)
      else if (c === '`') this.backtick()
      else {
        this.text += c
        this.pos += 1
      }
    }
  }

  private doubleEscape(): void {
    const next = this.peek(1)
    if (next === '\n') this.pos += 2
    else if (ESCAPABLE_IN_DOUBLE.has(next)) {
      this.text += next
      this.pos += 2
    } else {
      this.text += '\\'
      this.pos += 1
    }
  }

  private dollar(inDouble: boolean): void {
    const next = this.peek(1)
    if (next === "'" && !inDouble) this.ansiC()
    else if (next === '"' && !inDouble) this.pos += 1
    else if (next === '(') this.commandSubstitution()
    else if (next === '{') this.braceExpansion()
    else {
      this.text += '$'
      this.pos += 1
    }
  }

  private ansiC(): void {
    let i = this.pos + 2
    while (i < this.src.length && this.src.charAt(i) !== "'")
      i += this.src.charAt(i) === '\\' ? 2 : 1
    if (i >= this.src.length) this.hooks.problem("unclosed $' quote")
    this.text += decodeAnsiC(this.src.slice(this.pos + 2, i))
    this.pos = Math.min(i + 1, this.src.length)
  }

  private commandSubstitution(): void {
    const close = matchParen(this.src, this.pos + 1)
    if (close < 0) {
      this.hooks.problem('unclosed $(')
      this.markDynamic()
      this.pos = this.src.length
      return
    }
    const inner = this.src.slice(this.pos + 2, close)
    this.pos = close + 1
    if (inner.startsWith('(') && inner.endsWith(')') && looksArithmetic(inner.slice(1, -1))) {
      this.markDynamic()
      return
    }
    this.useSubstitution(inner)
  }

  private backtick(): void {
    const close = matchBacktick(this.src, this.pos)
    if (close < 0) {
      this.hooks.problem('unclosed backtick')
      this.markDynamic()
      this.pos = this.src.length
      return
    }
    const inner = this.src.slice(this.pos + 1, close).replace(/\\([`\\$])/g, '$1')
    this.pos = close + 1
    this.useSubstitution(inner)
  }

  private processSubstitution(): void {
    const close = matchParen(this.src, this.pos + 1)
    if (close < 0) {
      this.hooks.problem('unclosed process substitution')
      this.markDynamic()
      this.pos = this.src.length
      return
    }
    const inner = this.src.slice(this.pos + 2, close)
    this.pos = close + 1
    this.markDynamic()
    this.subs.push(...this.hooks.substitute(inner).commands)
  }

  private useSubstitution(inner: string): void {
    const result = this.hooks.substitute(inner)
    this.subs.push(...result.commands)
    if (result.staticText === undefined) this.markDynamic()
    else this.text += result.staticText
  }

  private braceExpansion(): void {
    const close = matchBrace(this.src, this.pos + 1)
    if (close < 0) {
      this.hooks.problem('unclosed ${')
      this.markDynamic()
      this.pos = this.src.length
      return
    }
    const inner = this.src.slice(this.pos + 2, close)
    this.pos = close + 1
    if (/^[A-Za-z_]\w*(:?[-=][^$`]*)?$/.test(inner)) this.text += `\${${inner}}`
    else {
      this.markDynamic()
      if (/\$|`/.test(inner)) this.subs.push(...new Lexer(inner, this.hooks).bodySubstitutions())
    }
  }

  private markDynamic(): void {
    this.dynamic = true
    this.text += DYNAMIC
  }
}

function isOperatorStart(c: string): boolean {
  return c === ';' || c === '&' || c === '|' || c === '(' || c === ')' || c === '<' || c === '>'
}

/** Split shell text into words, operators and redirects. Never throws; problems go to the hooks. */
export function lex(source: string, hooks: LexHooks): readonly Token[] {
  return new Lexer(source, hooks).run()
}
