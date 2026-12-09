/** Index of the `)` that closes the `(` at `open`, skipping quotes and escapes; -1 if none. */
export function matchParen(source: string, open: number): number {
  let depth = 0
  let i = open
  while (i < source.length) {
    const c = source.charAt(i)
    if (c === '\\') i += 2
    else if (c === "'") i = skipSingle(source, i)
    else if (c === '"') i = skipDouble(source, i)
    else {
      if (c === '(') depth += 1
      if (c === ')') depth -= 1
      if (depth === 0) return i
      i += 1
    }
    if (i < 0) return -1
  }
  return -1
}

function skipSingle(source: string, open: number): number {
  const end = source.indexOf("'", open + 1)
  return end < 0 ? -1 : end + 1
}

function skipDouble(source: string, open: number): number {
  let i = open + 1
  while (i < source.length) {
    const c = source.charAt(i)
    if (c === '\\') i += 2
    else if (c === '"') return i + 1
    else if (c === '$' && source.charAt(i + 1) === '(') {
      const close = matchParen(source, i + 1)
      if (close < 0) return -1
      i = close + 1
    } else i += 1
  }
  return -1
}

/** Index of the `}` that closes the `{` at `open`; -1 if none. */
export function matchBrace(source: string, open: number): number {
  let depth = 0
  for (let i = open; i < source.length; i += 1) {
    const c = source.charAt(i)
    if (c === '\\') i += 1
    else if (c === '{') depth += 1
    else if (c === '}') {
      depth -= 1
      if (depth === 0) return i
    }
  }
  return -1
}

/** Index of the closing backtick after `open`, honouring backslash escapes; -1 if none. */
export function matchBacktick(source: string, open: number): number {
  for (let i = open + 1; i < source.length; i += 1) {
    const c = source.charAt(i)
    if (c === '\\') i += 1
    else if (c === '`') return i
  }
  return -1
}

/** True when `$(( ... ))` content is plain arithmetic rather than a nested subshell. */
export function looksArithmetic(inner: string): boolean {
  return /^[\w\s+\-*/%()<>=!&|^~?:,$]*$/.test(inner) && !/[A-Za-z_]\w*\s+[-\w]/.test(inner)
}
