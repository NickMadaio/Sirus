import { tmpdir } from 'node:os'
import { basename, dirname, isAbsolute, join, parse, relative, resolve, sep } from 'node:path'
import type {
  Settings,
  SetupBrainBody,
  SetupBrainDone,
  SetupBrainFind,
  BrainInfo,
} from '@sirus/app-api'
import { SirusError } from '@sirus/contracts'
import {
  adoptBrain,
  createBrain,
  findBrain,
  locateBrain,
  locatorFilePath,
  nodeBrainFs,
  readMarker,
  scanForCandidates,
  type BrainFs,
  type BrainHandle,
  type BrainSetupResult,
  type FindBrainResult,
} from '@sirus/memory'
import { brainDisplayName, toCandidates } from './brain-candidates.js'
import type { SetupDeps } from './types.js'

const SYNC_MARKERS: readonly (readonly [RegExp, string])[] = [
  [/Mobile Documents|CloudDocs/i, 'iCloud'],
  [/OneDrive/i, 'OneDrive'],
]

export const SCAN_EXPLANATION =
  'SIRUS can look for an existing brain in your Documents folder, two levels deep. ' +
  'On a Mac this may make the system ask whether SIRUS can read Documents, so it only looks when you say so.'

function documentsDir(deps: SetupDeps): string {
  return join(deps.homeDir, 'Documents')
}

/** Where "Create" puts a new brain unless the user picks a folder. */
export function defaultBrainPath(deps: SetupDeps): string {
  return join(documentsDir(deps), 'Brain')
}

/** `~` and `~/folder` mean the user's home folder. */
export function expandHome(input: string, homeDir: string): string {
  const text = input.trim()
  if (text === '~') return homeDir
  return text.startsWith('~/') || text.startsWith('~\\') ? join(homeDir, text.slice(2)) : text
}

function locatorFile(deps: SetupDeps): string {
  return locatorFilePath({ platform: deps.platform, home: deps.homeDir, env: deps.env })
}

function infoOf(handle: BrainHandle): BrainInfo {
  return {
    path: handle.root,
    id: handle.marker.id,
    mode: handle.marker.mode,
    readOnly: handle.readOnly,
    name: brainDisplayName(handle.marker.createdBy, handle.root),
  }
}

async function syncNoteFor(deps: SetupDeps): Promise<string | undefined> {
  const fs = deps.brainFs ?? nodeBrainFs
  const real = await fs.realpath(documentsDir(deps))
  const hit = SYNC_MARKERS.find(([pattern]) => pattern.test(real))
  return hit === undefined
    ? undefined
    : `Your Documents folder is synced by ${hit[1]}, so a brain there will sync too. That is fine, but good to know.`
}

function toFind(result: FindBrainResult): Omit<SetupBrainFind, 'defaultPath' | 'scanned'> {
  switch (result.status) {
    case 'found':
      return {
        status: 'found',
        reason: result.reason,
        brain: infoOf(result.brain),
        source: result.source,
        candidates: [],
      }
    case 'choose':
      return {
        status: 'choose',
        reason: result.reason,
        candidates: toCandidates(result.candidates, result.folders),
      }
    case 'unavailable':
      return {
        status: 'unavailable',
        reason: result.reason,
        candidates: [],
        unavailablePath: result.path,
      }
    case 'none':
      return { status: 'none', reason: result.reason, candidates: [] }
  }
}

/** Where a brain another app made is likely to sit. Only read when the user asks to look. */
function scanRoots(deps: SetupDeps): readonly string[] {
  return [documentsDir(deps), join(deps.homeDir, 'Desktop')]
}

type Candidate = SetupBrainFind['candidates'][number]

function asCandidate(brain: BrainInfo): Candidate {
  return {
    path: brain.path,
    id: brain.id,
    kind: 'brain',
    name: brain.name ?? brain.path,
    noteCount: 0,
    lastModifiedMs: 0,
  }
}

/**
 * The brain in use plus every other brain or notes folder the scan can see, so a brain found
 * through settings or the locator never hides the rest.
 */
async function withOthers(
  deps: SetupDeps,
  base: Omit<SetupBrainFind, 'defaultPath' | 'scanned'>,
  roots: readonly string[],
): Promise<Candidate[]> {
  if (base.status !== 'found') return [...base.candidates]
  const scanned = await scanForCandidates(deps.brainFs ?? nodeBrainFs, roots)
  const others = toCandidates(scanned.brains, scanned.folders)
  const used = base.brain
  if (used === undefined) return others
  const same = others.find((item) => item.path === used.path)
  return [same ?? asCandidate(used), ...others.filter((item) => item.path !== used.path)]
}

/**
 * Look for the user's brain: their settings, then the shared locator, then (only if asked) a
 * scan of Documents. It reads and never writes.
 */
export async function findSetupBrain(
  deps: SetupDeps,
  settings: Settings,
  scan: boolean,
): Promise<SetupBrainFind> {
  const roots = scan ? scanRoots(deps) : []
  const result = await findBrain({
    settingsPath: settings.brainPath,
    locator: locatorFile(deps),
    scanRoots: roots,
    ...(deps.brainFs === undefined ? {} : { fs: deps.brainFs }),
  })
  const syncNote = await syncNoteFor(deps)
  const base = toFind(result)
  const candidates = scan ? await withOthers(deps, base, roots) : base.candidates
  return {
    ...base,
    candidates,
    defaultPath: defaultBrainPath(deps),
    scanned: scan,
    ...(syncNote === undefined ? {} : { syncNote }),
  }
}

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

/** True when `child` is `parent` or lives anywhere under it. A name like `..x` is not "outside". */
function isInside(parent: string, child: string): boolean {
  const path = relative(parent, child)
  return path === '' || (path !== '..' && !path.startsWith(`..${sep}`) && !isAbsolute(path))
}

/** The real path of the deepest folder that exists, with the not-yet-made rest put back on. */
async function realPathOf(fs: BrainFs, path: string): Promise<string> {
  const rest: string[] = []
  let current = path
  for (;;) {
    if ((await fs.stat(current).catch(() => null)) !== null) {
      return join(await fs.realpath(current), ...[...rest].reverse())
    }
    const parent = dirname(current)
    if (parent === current) return path
    rest.push(basename(current))
    current = parent
  }
}

interface FolderRules {
  readonly home: string
  readonly data: string
  readonly temp: string
  readonly workspaces: readonly string[]
}

async function rulesFor(deps: SetupDeps, roots: readonly string[]): Promise<FolderRules> {
  const fs = deps.brainFs ?? nodeBrainFs
  return {
    home: await realPathOf(fs, resolve(deps.homeDir)),
    data: await realPathOf(fs, resolve(deps.dataDir)),
    temp: await realPathOf(fs, resolve(tmpdir())),
    workspaces: await Promise.all(
      roots
        .filter((root) => root.trim() !== '')
        .map((root) => realPathOf(fs, resolve(expandHome(root, deps.homeDir)))),
    ),
  }
}

function isSystemFolder(deps: SetupDeps, target: string, rules: FolderRules): boolean {
  if (isInside(rules.home, target) || isInside(rules.temp, target)) return false
  if (deps.platform === 'win32') return WINDOWS_SYSTEM.test(target)
  return SYSTEM_FOLDERS.some((folder) => isInside(folder, target))
}

/** Throws when a real (link-free) folder is one a brain must not be. */
function assertFolderAllowed(deps: SetupDeps, target: string, rules: FolderRules): void {
  if (parse(target).root === target || isSystemFolder(deps, target, rules)) {
    throw new SirusError(
      'validation',
      "A brain can't live in a system folder. Pick a folder of your own.",
    )
  }
  if (isInside(target, rules.home)) {
    throw new SirusError(
      'validation',
      "A brain can't be your whole home folder, or a folder above it. Pick a folder inside it.",
    )
  }
  if (isInside(rules.data, target)) {
    throw new SirusError('validation', "A brain can't live inside SIRUS's own data folder.")
  }
  if (isInside(target, rules.data)) {
    throw new SirusError('validation', "A brain can't contain SIRUS's own data folder.")
  }
  if (rules.workspaces.some((root) => isInside(target, root))) {
    throw new SirusError(
      'validation',
      "A brain can't be a workspace folder, or a folder that holds one.",
    )
  }
}

/**
 * A path the user typed, made absolute and checked after links are followed: not the home folder,
 * a system folder, SIRUS's data folder, or a workspace folder (or anything above those).
 */
export async function checkBrainPath(
  deps: SetupDeps,
  input: string,
  workspaceRoots: readonly string[] = [],
): Promise<string> {
  const expanded = expandHome(input, deps.homeDir)
  if (!isAbsolute(expanded)) {
    throw new SirusError('validation', 'Enter a full folder path, such as ~/Documents/Brain.')
  }
  const target = resolve(expanded)
  const real = await realPathOf(deps.brainFs ?? nodeBrainFs, target)
  assertFolderAllowed(deps, real, await rulesFor(deps, workspaceRoots))
  return target
}

const NOTE_SEARCH_LIMIT = 5000
const NOTE_SEARCH_DEPTH = 6

/** Whether a folder has at least one .md file, looking a few levels down. */
async function hasNotes(fs: BrainFs, folder: string, depth = 0): Promise<boolean> {
  let entries: readonly { readonly name: string; readonly isDirectory: boolean }[]
  try {
    entries = (await fs.readdir(folder)).slice(0, NOTE_SEARCH_LIMIT)
  } catch {
    return true
  }
  if (entries.some((entry) => !entry.isDirectory && /\.md$/i.test(entry.name))) return true
  if (depth >= NOTE_SEARCH_DEPTH) return false
  for (const entry of entries) {
    if (entry.isDirectory && !entry.name.startsWith('.')) {
      if (await hasNotes(fs, join(folder, entry.name), depth + 1)) return true
    }
  }
  return false
}

async function assertAdoptable(
  deps: SetupDeps,
  body: SetupBrainBody,
  target: string,
): Promise<void> {
  if (body.action !== 'adopt' || body.confirmEmpty === true) return
  if (await hasMarker(deps, target)) return
  if (await hasNotes(deps.brainFs ?? nodeBrainFs, target)) return
  throw new SirusError(
    'validation',
    'That folder has no notes (.md files) in it. Confirm to use it as a brain anyway.',
    { details: { needsConfirm: 'empty-folder' } },
  )
}

async function hasMarker(deps: SetupDeps, target: string): Promise<boolean> {
  return (await readMarker(deps.brainFs ?? nodeBrainFs, target)).kind === 'ok'
}

async function run(
  deps: SetupDeps,
  body: SetupBrainBody,
  target: string,
): Promise<BrainSetupResult> {
  const options = {
    locatorFile: locatorFile(deps),
    clock: deps.clock,
    ...(deps.brainFs === undefined ? {} : { fs: deps.brainFs }),
  }
  if (body.action === 'create') return createBrain(target, options)
  if (body.action === 'adopt' && !(await hasMarker(deps, target))) {
    return adoptBrain(target, options)
  }
  // A folder the user chose that is already a brain is used as it is.
  return locateBrain(target, options)
}

function notesFor(result: BrainSetupResult, body: SetupBrainBody): string[] {
  const notes: string[] = []
  if (result.brain.readOnly) {
    notes.push('This brain is read-only here, so SIRUS can read it but not add to it.')
  }
  if (result.locator === 'kept-existing') {
    notes.push('Another app already told the shared locator where its brain is, so that was kept.')
  }
  if (result.locator === 'failed') {
    notes.push('SIRUS could not write the shared locator. It still knows where this brain is.')
  }
  if (body.action === 'adopt') {
    notes.push('Your existing files were not moved, renamed or changed.')
  }
  return notes
}

/** Create, adopt or locate a brain, and remember its path in the settings. */
export async function applySetupBrain(
  deps: SetupDeps,
  settings: Settings,
  body: SetupBrainBody,
): Promise<{ readonly done: SetupBrainDone; readonly settings: Settings }> {
  const target = await checkBrainPath(deps, body.path, settings.workspaceRoots)
  await assertAdoptable(deps, body, target)
  const result = await run(deps, body, target)
  const fs = deps.brainFs ?? nodeBrainFs
  assertFolderAllowed(
    deps,
    await realPathOf(fs, result.brain.root),
    await rulesFor(deps, settings.workspaceRoots),
  )
  return {
    done: {
      brain: infoOf(result.brain),
      locator: result.locator,
      notes: notesFor(result, body),
    },
    settings: { ...settings, brainPath: result.brain.root },
  }
}
