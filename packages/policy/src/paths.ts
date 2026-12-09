import { posix } from 'node:path'
import { expandText, type Env } from './expand.js'
import { hasGlobChars, shellGlobRegex } from './glob.js'
import { defaultProtected, TOP_LEVEL_DIRS, type ProtectedEntry } from './protected-defaults.js'

export type Zone = 'workspace' | 'elsewhere' | 'protected'

/** One path argument after expansion, normalisation and symlink resolution. */
export interface Located {
  readonly raw: string
  /** Absolute, with `..` collapsed textually. */
  readonly lexical: string
  /** Absolute, with symlinks followed (`..` applied after each link, as the OS does). */
  readonly real: string
  readonly zone: Zone
  /** Why the zone is protected. */
  readonly reason: string | undefined
  /** True when this path is a folder that holds a protected place (deleting it deletes that). */
  readonly containsProtected: boolean
  /** True when the path is, or is inside, a place that holds secrets (keys, keychain, history). */
  readonly secret: boolean
  /** True when the path is a folder that holds a secret place. */
  readonly containsSecret: boolean
  readonly unresolved: boolean
  readonly glob: boolean
  /** True when the path looks like it is inside the project but a symlink leads out of it. */
  readonly viaLink: boolean
}

/** A protected place with its own reason, and whether even reading it needs a yes. */
export interface ProtectedPathSpec {
  readonly path: string
  readonly reason?: string
  readonly secret?: boolean
}

export interface PathPolicyOptions {
  readonly workspaceRoots: readonly string[]
  /**
   * Extra protected places (SIRUS's own data files, the brain folder): absolute paths, or a spec
   * to make a place secret (reads ask too) or to give it a reason of its own.
   */
  readonly protectedPaths?: readonly (string | ProtectedPathSpec)[]
  readonly env: Env
  /** Follow symlinks. May throw for paths that do not exist. */
  readonly realpath: (path: string) => string
}

export interface PathPolicy {
  readonly home: string | undefined
  /** The best reading first, then worst-case readings of unresolved parts. */
  locate(raw: string, cwd: string, env?: Env): readonly Located[]
  /** Would deleting or re-permissioning this path wreck the machine, the home folder or the project? */
  isCatastrophic(located: Located, cwd: string, includeProject?: boolean): boolean
}

interface ProtectedForm extends ProtectedEntry {
  readonly lower: string
}

const trimSlash = (path: string): string => (path.length > 1 ? path.replace(/\/+$/, '') : path)
const isUnder = (path: string, root: string): boolean =>
  root === '/' || path === root || path.startsWith(`${root}/`)
const isEqualOrAncestor = (path: string, descendant: string): boolean => isUnder(descendant, path)

export function createPathPolicy(options: PathPolicyOptions): PathPolicy {
  const home = options.env.HOME === undefined ? undefined : trimSlash(options.env.HOME)
  const tryReal = (path: string): string | undefined => {
    try {
      return trimSlash(options.realpath(path))
    } catch {
      return undefined
    }
  }
  const entries = protectedForms(home, options.protectedPaths ?? [], tryReal)
  const roots = rootForms(options.workspaceRoots, tryReal)
  const homes = home === undefined ? [] : [home, tryReal(home)].filter(isString)

  const zoneOf = (path: string): { zone: Zone; entry: ProtectedForm | undefined } => {
    const lower = path.toLowerCase()
    const entry = entries.find((candidate) => isUnder(lower, candidate.lower))
    if (entry) return { zone: 'protected', entry }
    return {
      zone: roots.some((root) => isUnder(path, root)) ? 'workspace' : 'elsewhere',
      entry: undefined,
    }
  }
  const holders = (path: string, glob: boolean): readonly ProtectedForm[] => {
    const lower = path.toLowerCase()
    if (glob) {
      const pattern = shellGlobRegex(lower)
      return entries.filter((entry) => ancestorsOf(entry.lower).some((dir) => pattern.test(dir)))
    }
    return entries.filter((entry) => isEqualOrAncestor(lower, entry.lower))
  }
  const reached = (lexical: string): ProtectedForm | undefined => {
    if (!hasGlobChars(lexical)) return undefined
    const segments = lexical.toLowerCase().split('/')
    return entries.find((entry) => {
      const depth = entry.lower.split('/').length
      return (
        segments.length >= depth &&
        shellGlobRegex(segments.slice(0, depth).join('/')).test(entry.lower)
      )
    })
  }
  const locateOne = (raw: string, cwd: string, unresolved: boolean): Located => {
    const lexical = posix.resolve(cwd, raw)
    const real = resolveReal(lexical, cwd, raw, tryReal)
    const glob = hasGlobChars(raw)
    const lex = zoneOf(lexical)
    const rea = zoneOf(real)
    const hit = lex.entry ?? rea.entry ?? reached(lexical)
    const contained = [...holders(lexical, glob), ...holders(real, false)]
    const zone: Zone = hit
      ? 'protected'
      : lex.zone === 'workspace' && rea.zone === 'workspace'
        ? 'workspace'
        : 'elsewhere'
    return {
      raw,
      lexical,
      real,
      zone,
      reason: hit?.reason,
      containsProtected: contained.length > 0,
      secret: hit?.secret === true,
      containsSecret: contained.some((entry) => entry.secret),
      unresolved,
      glob,
      viaLink: lex.zone === 'workspace' && rea.zone !== 'workspace',
    }
  }

  const locate = (raw: string, cwd: string, env: Env = options.env): readonly Located[] => {
    if (!posix.isAbsolute(cwd)) cwd = '/'
    const expanded = expandText(raw, env)
    const readings = [expanded.text, ...expanded.alternates]
    return readings.map((text) => locateOne(text, cwd, expanded.unresolved))
  }

  const catastrophicDir = (dir: string): boolean =>
    TOP_LEVEL_DIRS.has(dir) ||
    homes.some((h) => isEqualOrAncestor(dir, h)) ||
    entries.some((entry) => isEqualOrAncestor(dir.toLowerCase(), entry.lower))

  const isCatastrophic = (located: Located, cwd: string, includeProject = true): boolean => {
    const forms = [located.lexical, located.real]
    if (located.glob && /^[*?[.]*[*?]/.test(posix.basename(located.lexical))) {
      return forms.some((form) => catastrophicDir(parentOf(form)))
    }
    const anchors = includeProject ? [cwd, ...roots] : []
    return forms.some(
      (form) => catastrophicDir(form) || anchors.some((anchor) => isEqualOrAncestor(form, anchor)),
    )
  }

  return { home, locate, isCatastrophic }
}

const isString = (value: string | undefined): value is string => value !== undefined
const ancestorsOf = (path: string): readonly string[] => {
  const parts = path.split('/').filter((part) => part !== '')
  return parts.map((_, index) => `/${parts.slice(0, index + 1).join('/')}`)
}
const parentOf = (path: string): string => (path === '/' ? '/' : posix.dirname(path))

function protectedForms(
  home: string | undefined,
  extra: readonly (string | ProtectedPathSpec)[],
  tryReal: (path: string) => string | undefined,
): readonly ProtectedForm[] {
  const base = [
    ...defaultProtected(home),
    ...extra.map((item) => {
      const spec = typeof item === 'string' ? { path: item } : item
      return {
        path: trimSlash(spec.path),
        reason: spec.reason ?? 'a protected folder',
        secret: spec.secret ?? false,
      }
    }),
  ]
  return base.flatMap((entry) => {
    const forms = [entry.path, tryReal(entry.path)].filter(isString)
    return [...new Set(forms)].map((path) => ({ ...entry, lower: path.toLowerCase() }))
  })
}

function rootForms(
  roots: readonly string[],
  tryReal: (path: string) => string | undefined,
): readonly string[] {
  const lexical = roots.map((root) => trimSlash(posix.resolve('/', root)))
  return [...new Set([...lexical, ...lexical.map(tryReal).filter(isString)])]
}

/**
 * Resolve symlinks segment by segment, so `link/..` goes to the link target's parent. Parts that
 * do not exist yet are kept as written. Glob segments stop the walk.
 */
function resolveReal(
  lexical: string,
  cwd: string,
  raw: string,
  tryReal: (path: string) => string | undefined,
): string {
  const absolute = posix.isAbsolute(raw) ? raw : `${cwd}/${raw}`
  let current = '/'
  for (const segment of absolute.split('/')) {
    if (segment === '' || segment === '.') continue
    if (segment === '..') {
      current = parentOf(current)
      continue
    }
    const candidate = posix.join(current, segment)
    if (hasGlobChars(segment)) {
      current = candidate
      continue
    }
    current = tryReal(candidate) ?? candidate
  }
  return current === '' ? lexical : current
}
