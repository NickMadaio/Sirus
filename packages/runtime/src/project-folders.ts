import { mkdir, readdir, realpath, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, isAbsolute, join, parse, relative, resolve, sep } from 'node:path'
import { SirusError } from '@sirus/contracts'

/** What the folder checks need to know about this machine; all injected. */
export interface FolderEnv {
  readonly home: string
  readonly dataDir: string
  readonly platform: NodeJS.Platform
}

export const NAME_LIMIT = 100

const SYSTEM_FOLDERS: readonly string[] = [
  '/System',
  '/usr',
  '/bin',
  '/sbin',
  '/etc',
  '/Library',
  '/Applications',
  '/private',
  '/var',
  '/dev',
  '/proc',
  '/sys',
  '/boot',
  '/lib',
]
const WINDOWS_SYSTEM = /^[a-z]:\\(windows|program files|program files \(x86\)|programdata)(\\|$)/i
// eslint-disable-next-line no-control-regex
const BAD_NAME_CHARS = /[/\\:\u0000-\u001f]/

// eslint-disable-next-line no-control-regex
const BAD_NAME_CHARS_ALL = /[/\\:\u0000-\u001f]/g

/** A safe project name taken from a folder's own name, for when the user gave none. */
export function nameFromFolder(base: string): string {
  const cleaned = base
    .replace(BAD_NAME_CHARS_ALL, '-')
    .replace(/^\.+/, '')
    .trim()
    .slice(0, NAME_LIMIT)
    .trim()
  return cleaned === '' ? 'Project' : cleaned
}

/** The key two folders are compared by: case does not tell folders apart on macOS and Windows. */
export const folderKey = (platform: NodeJS.Platform, path: string): string =>
  platform === 'darwin' || platform === 'win32' ? path.toLowerCase() : path

/** True when `child` is `parent` or lives anywhere under it. */
export function isInside(parent: string, child: string): boolean {
  const path = relative(parent, child)
  return path === '' || (path !== '..' && !path.startsWith(`..${sep}`) && !isAbsolute(path))
}

/** A name that is safe as one folder name and as a title: trimmed, no separators, no leading dot. */
export function sanitizeProjectName(raw: string): string {
  const name = raw.trim()
  if (name === '') throw new SirusError('validation', 'Give the project a name.')
  if (name.length > NAME_LIMIT) {
    throw new SirusError('validation', `A project name is at most ${String(NAME_LIMIT)} letters.`)
  }
  if (BAD_NAME_CHARS.test(name)) {
    throw new SirusError(
      'validation',
      'A project name cannot contain / \\ : or control characters.',
    )
  }
  if (name.startsWith('.')) {
    throw new SirusError('validation', 'A project name cannot start with a dot.')
  }
  return name
}

/** The real path of the deepest folder that exists, with the not-yet-made rest put back on. */
export async function realPathOf(path: string): Promise<string> {
  const rest: string[] = []
  let current = path
  for (;;) {
    if ((await stat(current).catch(() => null)) !== null) {
      return join(await realpath(current), ...[...rest].reverse())
    }
    const parent = dirname(current)
    if (parent === current) return path
    rest.push(basename(current))
    current = parent
  }
}

interface RealRules {
  readonly home: string
  readonly data: string
  readonly temp: string
}

async function rulesFor(env: FolderEnv): Promise<RealRules> {
  return {
    home: await realPathOf(resolve(env.home)),
    data: await realPathOf(resolve(env.dataDir)),
    temp: await realPathOf(resolve(tmpdir())),
  }
}

function isSystem(env: FolderEnv, target: string, rules: RealRules): boolean {
  if (isInside(rules.home, target) || isInside(rules.temp, target)) return false
  if (env.platform === 'win32') return WINDOWS_SYSTEM.test(target)
  return target === '/Volumes' || SYSTEM_FOLDERS.some((folder) => isInside(folder, target))
}

/** `~/Library` and any dot-folder in the home folder hold settings and secrets, not projects. */
function isHiddenInHome(target: string, home: string): boolean {
  if (!isInside(home, target)) return false
  const first = relative(home, target).split(sep)[0] ?? ''
  return first.startsWith('.') || first.toLowerCase() === 'library'
}

const refuse = (message: string): never => {
  throw new SirusError('validation', message)
}

/** Throws when a real (link-free) folder is one a project must not be. */
function assertAllowed(env: FolderEnv, target: string, rules: RealRules): void {
  if (parse(target).root === target || isSystem(env, target, rules)) {
    refuse("A project can't be a system folder. Pick a folder of your own.")
  }
  if (isInside(target, rules.home)) {
    refuse("A project can't be your whole home folder, or a folder above it. Pick one inside it.")
  }
  if (isHiddenInHome(target, rules.home)) {
    refuse("A project can't be a hidden or system folder in your home.")
  }
  if (isInside(rules.data, target) || isInside(target, rules.data)) {
    refuse("A project can't be SIRUS's own data folder, or hold it.")
  }
}

function absolute(path: string, what: string): string {
  if (!isAbsolute(path)) refuse(`${what} must be a full path.`)
  return resolve(path)
}

/** An existing folder, checked after links are followed. Returns its real path. */
export async function checkSelectedFolder(env: FolderEnv, folder: string): Promise<string> {
  const target = absolute(folder, 'The folder')
  const info = await stat(target).catch(() => null)
  if (info === null) refuse(`There is no folder at ${target}.`)
  if (info?.isDirectory() !== true) refuse(`${target} is not a folder.`)
  const real = await realpath(target)
  assertAllowed(env, real, await rulesFor(env))
  return real
}

export interface CreateFolderInput {
  readonly name: string
  readonly parent: string
}

/** Make `<parent>/<name>` (an existing empty folder is fine). Returns its real path. */
export async function createProjectFolder(
  env: FolderEnv,
  input: CreateFolderInput,
): Promise<string> {
  const name = sanitizeProjectName(input.name)
  const parent = absolute(input.parent, 'The parent folder')
  const target = join(await realPathOf(parent), name)
  assertAllowed(env, await realPathOf(target), await rulesFor(env))
  const info = await stat(target).catch(() => null)
  if (info !== null && !info.isDirectory()) refuse(`${target} already exists and is not a folder.`)
  if (info !== null && (await readdir(target)).length > 0) {
    refuse(`${target} already exists and has files in it. Pick another name, or select it instead.`)
  }
  await mkdir(target, { recursive: true }).catch((cause: unknown) => {
    const why = cause instanceof Error ? cause.message : 'unknown error'
    throw new SirusError('validation', `Could not make the folder ${target}: ${why}`)
  })
  return realpath(target)
}
