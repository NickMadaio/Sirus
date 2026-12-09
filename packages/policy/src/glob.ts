const SPECIAL = /[.+^${}()|\\]/g

function segmentToRegex(segment: string): string {
  let out = ''
  for (let i = 0; i < segment.length; i += 1) {
    const c = segment.charAt(i)
    if (c === '*') out += '[^/]*'
    else if (c === '?') out += '[^/]'
    else if (c === '[') {
      const close = segment.indexOf(']', i + 2)
      if (close < 0) out += '\\['
      else {
        out += `[${segment
          .slice(i + 1, close)
          .replace(/^!/, '^')
          .replace(/\\/g, '\\\\')}]`
        i = close
      }
    } else out += c.replace(SPECIAL, '\\$&')
  }
  return out
}

/**
 * Compile a glob. `*` and `?` stay inside one path segment, `**` crosses segments, `[abc]` is a
 * class. Without `pathMode`, `*` also matches `/` so command text like `git *` works.
 */
export function compileGlob(
  pattern: string,
  options: { readonly pathMode?: boolean } = {},
): RegExp {
  if (options.pathMode !== true) {
    const body = pattern
      .split('*')
      .map((part) => part.replace(/[.+^${}()|\\[\]]/g, '\\$&').replaceAll('?', '.'))
      .join('[\\s\\S]*')
    return new RegExp(`^${body}$`, 's')
  }
  const body = pattern
    .split('**')
    .map((chunk) => chunk.split('/').map(segmentToRegex).join('/'))
    .join('.*')
  return new RegExp(`^${body}$`)
}

export function globMatches(pattern: string, text: string, pathMode = false): boolean {
  return compileGlob(pattern, { pathMode }).test(text)
}

export function hasGlobChars(text: string): boolean {
  return /[*?[]/.test(text)
}

/**
 * Regex for a shell pattern that follows dotfile rules: a segment only matches a name starting
 * with `.` if the pattern segment itself starts with `.`. Used to ask "could `~/*` reach `.ssh`?".
 */
export function shellGlobRegex(pattern: string): RegExp {
  const segments = pattern.split('/').map((segment) => {
    const guard = segment.startsWith('.') || segment === '' ? '' : '(?!\\.)'
    return guard + segmentToRegex(segment)
  })
  return new RegExp(`^${segments.join('/')}$`)
}
