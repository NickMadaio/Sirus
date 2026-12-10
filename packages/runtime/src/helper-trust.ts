import { lstatSync, realpathSync, statSync, type Stats } from 'node:fs'
import { dirname } from 'node:path'
import type { ExecFn } from '@sirus/platform'

export type Trust = { readonly ok: true } | { readonly ok: false; readonly reason: string }

/** The parts of the file system and the machine the check reads. Tests pass fakes. */
export interface TrustDeps {
  readonly lstat: (path: string) => Pick<Stats, 'isFile' | 'isSymbolicLink' | 'uid' | 'mode'>
  readonly realpath: (path: string) => string
  /** The current user's id; undefined where there are none (Windows), which skips owner checks. */
  readonly uid: number | undefined
  readonly platform: NodeJS.Platform
  readonly exec: ExecFn
}

const GROUP_WRITE = 0o020
const OTHER_WRITE = 0o002
const EXECUTABLE = 0o111

export function realTrustDeps(exec: ExecFn, platform: NodeJS.Platform): TrustDeps {
  return {
    lstat: (path) => lstatSync(path),
    realpath: (path) => realpathSync(path),
    uid: process.getuid?.(),
    platform,
    exec,
  }
}

const fail = (reason: string): Trust => ({ ok: false, reason })

function ownedByUs(uid: number | undefined, owner: number): boolean {
  return uid === undefined || owner === uid || owner === 0
}

function checkFile(path: string, deps: TrustDeps): Trust | undefined {
  const stat = deps.lstat(path)
  if (stat.isSymbolicLink() || !stat.isFile()) return fail('it is not a regular file')
  if (!ownedByUs(deps.uid, stat.uid)) return fail('it belongs to another user')
  if ((stat.mode & (GROUP_WRITE | OTHER_WRITE)) !== 0) return fail('other users can write to it')
  if ((stat.mode & EXECUTABLE) === 0) return fail('it is not executable')
  return undefined
}

/** Every folder above the file: ours or root's, and not writable by others. */
function checkParents(file: string, deps: TrustDeps): Trust | undefined {
  for (let dir = dirname(file); ; dir = dirname(dir)) {
    const stat = deps.lstat(dir)
    if (!ownedByUs(deps.uid, stat.uid)) return fail('a folder above it belongs to another user')
    const ours = deps.uid !== undefined && stat.uid === deps.uid
    const blocked = OTHER_WRITE | (ours ? GROUP_WRITE : 0)
    if ((stat.mode & blocked) !== 0) return fail('a folder above it is writable by other users')
    if (dirname(dir) === dir) return undefined
  }
}

const bundleOf = (file: string): string => {
  const index = file.indexOf('.app/')
  return index < 0 ? file : file.slice(0, index + '.app'.length)
}

async function checkSignature(file: string, deps: TrustDeps): Promise<Trust | undefined> {
  const verified = await deps
    .exec('codesign', ['--verify', '--strict', bundleOf(file)], { timeoutMs: 20_000 })
    .catch(() => undefined)
  return verified?.code === 0 ? undefined : fail('its code signature does not verify')
}

/**
 * Is this file one SIRUS should start? A regular file (not a link) owned by the user, not
 * writable by others, in folders nobody else can change, and on macOS with a valid code
 * signature. Never starts the helper itself.
 */
export async function checkHelperTrust(path: string, deps: TrustDeps): Promise<Trust> {
  try {
    const own = checkFile(path, deps)
    if (own !== undefined) return own
    const real = deps.realpath(path)
    const parents = checkParents(real, deps)
    if (parents !== undefined) return parents
    if (deps.platform !== 'darwin') return { ok: true }
    return (await checkSignature(real, deps)) ?? { ok: true }
  } catch {
    return fail('it could not be inspected')
  }
}

/**
 * Remembers a passing check for as long as the file looks the same (`stamp`), so a status poll
 * does not run `codesign` again every few seconds. A refusal is never remembered, and callers
 * that overlap share one check.
 */
export function cachedTrust(
  check: (path: string) => Promise<Trust>,
  stamp: (path: string) => string | undefined,
): (path: string) => Promise<Trust> {
  const passed = new Map<string, string>()
  const pending = new Map<string, Promise<Trust>>()
  return async (path) => {
    const now = stamp(path)
    if (now !== undefined && passed.get(path) === now) return { ok: true }
    const key = `${path}\0${now ?? ''}`
    const running = pending.get(key)
    if (running !== undefined) return running
    const started = check(path)
      .then((result) => {
        if (result.ok && now !== undefined) passed.set(path, now)
        else passed.delete(path)
        return result
      })
      .finally(() => {
        pending.delete(key)
      })
    pending.set(key, started)
    return started
  }
}

/** The file's size and modification time, or undefined when it cannot be read. */
export function fileStamp(path: string): string | undefined {
  try {
    const stat = statSync(path)
    return `${String(stat.size)}:${String(stat.mtimeMs)}`
  } catch {
    return undefined
  }
}
