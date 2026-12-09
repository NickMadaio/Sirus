const SIMPLE: Readonly<Record<string, string>> = {
  n: '\n',
  t: '\t',
  r: '\r',
  a: '\u0007',
  b: '\b',
  e: '\u001b',
  E: '\u001b',
  f: '\f',
  v: '\v',
  '\\': '\\',
  "'": "'",
  '"': '"',
  '?': '?',
}

interface Decoded {
  readonly text: string
  readonly next: number
}

function numeric(source: string, at: number, pattern: RegExp, radix: number): Decoded | undefined {
  const match = pattern.exec(source.slice(at))
  if (!match) return undefined
  const code = Number.parseInt(match[0], radix)
  return { text: String.fromCodePoint(Math.min(code, 0x10ffff)), next: at + match[0].length }
}

function escapeAt(source: string, at: number): Decoded {
  const c = source.charAt(at)
  const simple = SIMPLE[c]
  if (simple !== undefined) return { text: simple, next: at + 1 }
  const found =
    c === 'x'
      ? numeric(source, at + 1, /^[0-9a-fA-F]{1,2}/, 16)
      : c === 'u'
        ? numeric(source, at + 1, /^[0-9a-fA-F]{1,4}/, 16)
        : c === 'U'
          ? numeric(source, at + 1, /^[0-9a-fA-F]{1,8}/, 16)
          : /[0-7]/.test(c)
            ? numeric(source, at, /^[0-7]{1,3}/, 8)
            : undefined
  return found ?? { text: `\\${c}`, next: at + 1 }
}

/** Decode the inside of `$'...'`. Unknown escapes are kept as written. */
export function decodeAnsiC(content: string): string {
  let out = ''
  let i = 0
  while (i < content.length) {
    const c = content.charAt(i)
    if (c !== '\\') {
      out += c
      i += 1
      continue
    }
    const decoded = escapeAt(content, i + 1)
    out += decoded.text
    i = decoded.next
  }
  return out
}
