/** A small glob: `*` (not `/`), `**` (anything), `?`. Matches the relative path or its name. */
export function globToRegExp(glob: string): RegExp {
  let source = ''
  for (let i = 0; i < glob.length; i += 1) {
    const char = glob[i] ?? ''
    if (char === '*' && glob[i + 1] === '*') {
      source += '.*'
      i += 1
    } else if (char === '*') source += '[^/]*'
    else if (char === '?') source += '[^/]'
    else source += char.replace(/[.+^${}()|[\]\\]/g, '\\$&')
  }
  return new RegExp(`^${source}$`)
}

export function matchesGlob(glob: string, relPath: string): boolean {
  const target = glob.includes('/') ? relPath : (relPath.split('/').pop() ?? relPath)
  return globToRegExp(glob).test(target)
}
