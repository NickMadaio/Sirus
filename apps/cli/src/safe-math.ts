/** A small arithmetic evaluator: numbers, + - * / % ^, unary minus and parentheses. Never `eval`. */

export class MathError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'MathError'
  }
}

type Token =
  { readonly kind: 'num'; readonly value: number } | { readonly kind: 'op'; readonly op: string }

const OPERATORS = new Set(['+', '-', '*', '/', '%', '^', '(', ')'])
const MAX_LENGTH = 200
const MAX_DEPTH = 50

function tokenize(text: string): readonly Token[] {
  const tokens: Token[] = []
  let index = 0
  while (index < text.length) {
    const char = text.charAt(index)
    if (/\s/.test(char)) {
      index += 1
    } else if (/[\d.]/.test(char)) {
      const match = /^\d*\.?\d+(?:[eE][+-]?\d+)?/.exec(text.slice(index))
      if (match === null) throw new MathError(`Bad number at position ${String(index + 1)}`)
      tokens.push({ kind: 'num', value: Number(match[0]) })
      index += match[0].length
    } else if (OPERATORS.has(char)) {
      tokens.push({ kind: 'op', op: char })
      index += 1
    } else {
      throw new MathError(`Unexpected "${char}" at position ${String(index + 1)}`)
    }
  }
  return tokens
}

interface Parsed {
  readonly value: number
  readonly next: number
}

class Parser {
  constructor(private readonly tokens: readonly Token[]) {}

  private opAt(index: number): string | undefined {
    const token = this.tokens[index]
    return token?.kind === 'op' ? token.op : undefined
  }

  parse(): number {
    const result = this.expression(0, 0)
    if (result.next < this.tokens.length)
      throw new MathError('Unexpected input after the expression')
    return result.value
  }

  private expression(start: number, depth: number): Parsed {
    let { value, next } = this.term(start, depth)
    for (let op = this.opAt(next); op === '+' || op === '-'; op = this.opAt(next)) {
      const right = this.term(next + 1, depth)
      value = op === '+' ? value + right.value : value - right.value
      next = right.next
    }
    return { value, next }
  }

  private term(start: number, depth: number): Parsed {
    let { value, next } = this.unary(start, depth)
    for (let op = this.opAt(next); op === '*' || op === '/' || op === '%'; op = this.opAt(next)) {
      const right = this.unary(next + 1, depth)
      if ((op === '/' || op === '%') && right.value === 0) throw new MathError('Division by zero')
      value =
        op === '*' ? value * right.value : op === '/' ? value / right.value : value % right.value
      next = right.next
    }
    return { value, next }
  }

  private unary(start: number, depth: number): Parsed {
    const op = this.opAt(start)
    if (op === '-' || op === '+') {
      const inner = this.unary(start + 1, depth)
      return { value: op === '-' ? -inner.value : inner.value, next: inner.next }
    }
    return this.power(start, depth)
  }

  private power(start: number, depth: number): Parsed {
    const base = this.atom(start, depth)
    if (this.opAt(base.next) !== '^') return base
    const exponent = this.unary(base.next + 1, depth)
    return { value: base.value ** exponent.value, next: exponent.next }
  }

  private atom(start: number, depth: number): Parsed {
    const token = this.tokens[start]
    if (token === undefined) throw new MathError('The expression ends too early')
    if (token.kind === 'num') return { value: token.value, next: start + 1 }
    if (token.op !== '(') throw new MathError(`Unexpected "${token.op}"`)
    if (depth >= MAX_DEPTH) throw new MathError('Too many nested parentheses')
    const inner = this.expression(start + 1, depth + 1)
    if (this.opAt(inner.next) !== ')') throw new MathError('Missing closing parenthesis')
    return { value: inner.value, next: inner.next + 1 }
  }
}

/** Evaluate an arithmetic expression. Throws `MathError` for anything else. */
export function evaluateExpression(text: string): number {
  if (text.length > MAX_LENGTH) throw new MathError('The expression is too long')
  const tokens = tokenize(text)
  if (tokens.length === 0) throw new MathError('The expression is empty')
  const value = new Parser(tokens).parse()
  if (!Number.isFinite(value)) throw new MathError('The result is not a finite number')
  return value
}
