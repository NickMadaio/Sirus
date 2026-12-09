import { DYNAMIC, type Word } from './shell/types.js'

export type Env = Readonly<Record<string, string | undefined>>

/** A word with `~` and `$VAR` expanded from a caller-supplied environment. */
export interface Expanded {
  /** Best guess at the value. Unknown parts stay as written. */
  readonly text: string
  /** True if some part (a variable, a substitution) could not be resolved. */
  readonly unresolved: boolean
  /** Worst-case readings for unresolved parts: unknown parts empty, and unknown parts as a name. */
  readonly alternates: readonly string[]
}

const PLACEHOLDER = 'DYNAMIC'
const VARIABLE = /\$(?:\{([A-Za-z_]\w*)(?::?[-=]([^}]*))?\}|([A-Za-z_]\w*)|([$?!@*#0-9-]))/g

function expandHome(text: string, env: Env): { text: string; unresolved: boolean } {
  const match = /^~([^/]*)/.exec(text)
  if (!match) return { text, unresolved: false }
  const user = match[1] ?? ''
  const home = env.HOME
  if (user !== '' || home === undefined || home === '') return { text, unresolved: true }
  return { text: home + text.slice(1), unresolved: false }
}

function expandVariables(text: string, env: Env): { text: string; unresolved: boolean } {
  let unresolved = false
  const replaced = text.replace(
    VARIABLE,
    (whole, braced?: string, fallback?: string, bare?: string) => {
      const value = env[braced ?? bare ?? '']
      if (value !== undefined) return value
      unresolved = true
      // `${X:-/}` is `/` when X is unset: keep the fallback so it is checked like any path.
      return fallback ?? whole
    },
  )
  return { text: replaced, unresolved }
}

function worstCases(text: string, unresolved: boolean): readonly string[] {
  if (!unresolved && !text.includes(DYNAMIC)) return []
  const empty = text.replace(VARIABLE, '').replaceAll(DYNAMIC, '')
  const named = text.replace(VARIABLE, PLACEHOLDER).replaceAll(DYNAMIC, PLACEHOLDER)
  return [empty, named].filter((candidate) => candidate !== '' && candidate !== text)
}

export function expandText(text: string, env: Env): Expanded {
  const home = expandHome(text, env)
  const vars = expandVariables(home.text, env)
  const unresolved = home.unresolved || vars.unresolved || vars.text.includes(DYNAMIC)
  return { text: vars.text, unresolved, alternates: worstCases(vars.text, unresolved) }
}

export function expandWord(word: Word, env: Env): Expanded {
  return expandText(word.text, env)
}

/** Readable text for cards and rule matching: computed parts shown as `$(...)`. */
export function displayText(text: string): string {
  return text.replaceAll(DYNAMIC, '$(...)')
}

const MAX_BRACE_RESULTS = 128

/** Split `a,b,{c,d}` on top-level commas; undefined if there is no top-level comma. */
function splitTopLevel(body: string): readonly string[] | undefined {
  const parts: string[] = []
  let depth = 0
  let start = 0
  for (let i = 0; i < body.length; i += 1) {
    const c = body.charAt(i)
    if (c === '{') depth += 1
    else if (c === '}') depth -= 1
    else if (c === ',' && depth === 0) {
      parts.push(body.slice(start, i))
      start = i + 1
    }
  }
  parts.push(body.slice(start))
  return parts.length > 1 ? parts : undefined
}

function sequence(body: string): readonly string[] | undefined {
  const match = /^(-?\d+)\.\.(-?\d+)$/.exec(body) ?? /^([a-zA-Z])\.\.([a-zA-Z])$/.exec(body)
  if (!match) return undefined
  const numeric = /\d/.test(match[1] ?? '')
  const from = numeric ? Number(match[1]) : (match[1] ?? '').charCodeAt(0)
  const to = numeric ? Number(match[2]) : (match[2] ?? '').charCodeAt(0)
  const length = Math.min(Math.abs(to - from) + 1, MAX_BRACE_RESULTS)
  const step = from <= to ? 1 : -1
  return Array.from({ length }, (_, i) => {
    const value = from + i * step
    return numeric ? String(value) : String.fromCharCode(value)
  })
}

/** Index of the `}` matching the `{` at `open`, or -1. */
function closingBrace(text: string, open: number): number {
  let depth = 0
  for (let i = open; i < text.length; i += 1) {
    if (text.charAt(i) === '{') depth += 1
    else if (text.charAt(i) === '}') {
      depth -= 1
      if (depth === 0) return i
    }
  }
  return -1
}

/**
 * Bash brace expansion: `/{bin,usr}` becomes `/bin` and `/usr`; `{1..3}` becomes 1, 2, 3.
 * `${...}` is left alone. Returns the text itself when nothing expands or it would expand too far.
 */
export function expandBraces(text: string): readonly string[] {
  for (let open = text.indexOf('{'); open >= 0; open = text.indexOf('{', open + 1)) {
    if (open > 0 && text.charAt(open - 1) === '$') continue
    const close = closingBrace(text, open)
    if (close < 0) continue
    const body = text.slice(open + 1, close)
    const options = splitTopLevel(body) ?? sequence(body)
    if (options === undefined) continue
    const prefix = text.slice(0, open)
    const suffix = text.slice(close + 1)
    const results = options.flatMap((option) => expandBraces(`${prefix}${option}${suffix}`))
    return results.length > MAX_BRACE_RESULTS ? [text] : results
  }
  return [text]
}
