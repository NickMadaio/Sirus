/** A lenient parse result: the value plus the names of the repairs it needed. */
export interface LenientParse {
  readonly value: unknown
  readonly repairs: readonly string[]
}

interface Scan {
  readonly out: string
  readonly repairs: readonly string[]
}

/** Copy a double-quoted string starting at `start`; returns the text and the next index. */
function copyDoubleQuoted(src: string, start: number): readonly [string, number] {
  let index = start + 1
  while (index < src.length && src[index] !== '"') index += src[index] === '\\' ? 2 : 1
  return [src.slice(start, index + 1), index + 1]
}

/** Convert a single-quoted string starting at `start` to a double-quoted one. */
function convertSingleQuoted(src: string, start: number): readonly [string, number] {
  let index = start + 1
  let body = ''
  while (index < src.length && src[index] !== "'") {
    const char = src[index] ?? ''
    if (char === '\\' && src[index + 1] === "'") {
      body += "'"
      index += 2
    } else if (char === '\\') {
      body += src.slice(index, index + 2)
      index += 2
    } else {
      body += char === '"' ? '\\"' : char
      index += 1
    }
  }
  return [`"${body}"`, index + 1]
}

const CLOSERS = new Set(['}', ']'])

function nextSignificant(src: string, from: number): string | undefined {
  const rest = src.slice(from).trimStart()
  return rest[0]
}

/** Fix single-quoted strings and trailing commas, leaving double-quoted strings alone. */
export function normalizeJsonish(src: string): Scan {
  let out = ''
  let index = 0
  const repairs = new Set<string>()
  while (index < src.length) {
    const char = src[index] ?? ''
    if (char === '"') {
      const [text, next] = copyDoubleQuoted(src, index)
      out += text
      index = next
    } else if (char === "'") {
      const [text, next] = convertSingleQuoted(src, index)
      out += text
      index = next
      repairs.add('single-quotes')
    } else if (char === ',' && CLOSERS.has(nextSignificant(src, index + 1) ?? '')) {
      repairs.add('trailing-comma')
      index += 1
    } else {
      out += char
      index += 1
    }
  }
  return { out, repairs: [...repairs] }
}

/** Index just past the object that opens at `start`, or -1 when it never closes. */
function objectEnd(text: string, start: number): number {
  let depth = 0
  let index = start
  while (index < text.length) {
    const char = text[index]
    if (char === '"') index = copyDoubleQuoted(text, index)[1] - 1
    else if (char === '{') depth += 1
    else if (char === '}') {
      depth -= 1
      if (depth === 0) return index + 1
    }
    index += 1
  }
  return -1
}

/** Every top-level balanced `{...}` in the text, in order. Braces inside "strings" are ignored. */
export function findJsonObjects(text: string): readonly string[] {
  const found: string[] = []
  let index = text.indexOf('{')
  while (index !== -1) {
    const end = objectEnd(text, index)
    if (end === -1) {
      index = text.indexOf('{', index + 1)
    } else {
      found.push(text.slice(index, end))
      index = text.indexOf('{', end)
    }
  }
  return found
}

function tryParse(text: string): { readonly value: unknown } | undefined {
  try {
    return { value: JSON.parse(text) as unknown }
  } catch {
    return undefined
  }
}

/** Strict parse, then a parse after fixing quotes and trailing commas. */
export function parseLenient(text: string): LenientParse | undefined {
  const strict = tryParse(text)
  if (strict) return { value: strict.value, repairs: [] }
  const { out, repairs } = normalizeJsonish(text)
  const fixed = tryParse(out)
  return fixed ? { value: fixed.value, repairs } : undefined
}

/** Parse the first balanced JSON object found in text (after the whole text fails to parse). */
export function parseFirstObject(text: string): LenientParse | undefined {
  const whole = parseLenient(text.trim())
  if (whole) return whole
  for (const candidate of findJsonObjects(text)) {
    const parsed = parseLenient(candidate)
    if (parsed) return { value: parsed.value, repairs: ['extract-object', ...parsed.repairs] }
  }
  return undefined
}
