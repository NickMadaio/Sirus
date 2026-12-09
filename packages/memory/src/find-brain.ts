import path from 'node:path'
import { nodeBrainFs, type BrainFs } from './brain-fs.js'
import { openBrain, type BrainHandle } from './brain-handle.js'
import { readLocator } from './locator.js'
import { BRAIN_DIR, readMarker, type BrainMarker } from './marker.js'
import {
  DEFAULT_SCAN_DEPTH,
  describeCandidate,
  scanForCandidates,
  type BrainCandidate,
  type FolderCandidate,
} from './scan.js'

export type BrainSource = 'settings' | 'locator' | 'scan'

export interface FindBrainOptions {
  /** `brain.path` from the app's own settings. */
  readonly settingsPath?: string | undefined
  /** The shared locator file. */
  readonly locator: string
  /** Folders to scan for a marker, such as Documents. */
  readonly scanRoots: readonly string[]
  readonly fs?: BrainFs
  readonly scanDepth?: number
  readonly writerVersion?: number
}

export type FindBrainResult =
  | {
      readonly status: 'found'
      readonly brain: BrainHandle
      readonly source: BrainSource
      readonly reason: string
    }
  | {
      readonly status: 'choose'
      readonly why: 'same-id-copies' | 'different-brains' | 'multiple-found' | 'folders-found'
      readonly candidates: readonly BrainCandidate[]
      /** Unmarked note vaults. Using one writes a marker, and only after the user says so. */
      readonly folders: readonly FolderCandidate[]
      readonly reason: string
    }
  | {
      readonly status: 'unavailable'
      readonly path: string
      readonly source: BrainSource
      readonly reason: string
    }
  | { readonly status: 'none'; readonly reason: string }

type Probe =
  | {
      readonly state: 'valid'
      readonly source: BrainSource
      readonly root: string
      readonly marker: BrainMarker
    }
  | {
      readonly state: 'unavailable'
      readonly source: BrainSource
      readonly root: string
      readonly why: string
    }
  | { readonly state: 'invalid'; readonly source: BrainSource; readonly root: string }

async function placeholderExists(fs: BrainFs, root: string): Promise<boolean> {
  const dir = path.join(root, BRAIN_DIR)
  const names = ['brain.json.icloud', '.brain.json.icloud']
  const stats = await Promise.all(names.map((name) => fs.stat(path.join(dir, name))))
  return stats.some((stat) => stat !== null)
}

async function probe(fs: BrainFs, root: string, source: BrainSource): Promise<Probe> {
  const stat = await fs.stat(root).catch(() => null)
  if (stat === null)
    return {
      state: 'unavailable',
      source,
      root,
      why: 'the folder is missing or its drive is not connected',
    }
  if (!stat.isDirectory) return { state: 'invalid', source, root }
  const read = await readMarker(fs, root)
  if (read.kind === 'ok') return { state: 'valid', source, root, marker: read.marker }
  if (read.kind === 'unreadable') return { state: 'unavailable', source, root, why: read.reason }
  if (read.kind === 'missing' && (await placeholderExists(fs, root))) {
    return {
      state: 'unavailable',
      source,
      root,
      why: 'the marker is an iCloud placeholder that has not downloaded yet',
    }
  }
  return { state: 'invalid', source, root }
}

async function samePlace(fs: BrainFs, a: string, b: string): Promise<boolean> {
  if (path.resolve(a) === path.resolve(b)) return true
  const [realA, realB] = await Promise.all([fs.realpath(a), fs.realpath(b)])
  return realA === realB
}

async function found(
  fs: BrainFs,
  options: FindBrainOptions,
  hit: { root: string; marker: BrainMarker; source: BrainSource },
  reason: string,
): Promise<FindBrainResult> {
  const brain = await openBrain(fs, hit.root, hit.marker, options)
  const note = brain.readOnly ? ` Opened read-only (${brain.readOnlyReason ?? 'unknown'}).` : ''
  return { status: 'found', brain, source: hit.source, reason: `${reason}${note}` }
}

type Valid = Extract<Probe, { state: 'valid' }>

async function chooseBetween(
  fs: BrainFs,
  options: FindBrainOptions,
  a: Valid,
  b: Valid,
): Promise<FindBrainResult> {
  const candidates = await Promise.all([a, b].map((v) => describeCandidate(fs, v.root, v.marker)))
  if (a.marker.id !== b.marker.id) {
    return {
      status: 'choose',
      why: 'different-brains',
      candidates,
      folders: [],
      reason:
        'Settings and the shared locator point to two different brains. Ask which one to use; leave the other untouched.',
    }
  }
  const current = await Promise.all([a, b].map((v) => samePlace(fs, v.marker.lastSeenPath, v.root)))
  const [aCurrent, bCurrent] = current
  if (aCurrent !== bCurrent) {
    const winner = aCurrent === true ? a : b
    return found(
      fs,
      options,
      winner,
      'Two copies of one brain; chose the one whose lastSeenPath matches where it is.',
    )
  }
  return {
    status: 'choose',
    why: 'same-id-copies',
    candidates,
    folders: [],
    reason: 'Two copies of the same brain look equally current. Never merge, never auto-pick.',
  }
}

interface Saved {
  readonly probes: readonly Probe[]
  readonly agree: boolean
}

async function probeSaved(fs: BrainFs, options: FindBrainOptions): Promise<Saved> {
  const locator = await readLocator(options.locator)
  const settings =
    options.settingsPath === undefined ? null : await probe(fs, options.settingsPath, 'settings')
  const located = locator === null ? null : await probe(fs, locator.path, 'locator')
  const agree =
    settings !== null && located !== null && (await samePlace(fs, settings.root, located.root))
  const probes = agree ? [settings] : [settings, located]
  return { probes: probes.filter((p): p is Probe => p !== null), agree }
}

function unavailableResult(down: Extract<Probe, { state: 'unavailable' }>): FindBrainResult {
  return {
    status: 'unavailable',
    path: down.root,
    source: down.source,
    reason: `The saved brain is unavailable: ${down.why}. Run without long-term memory and offer Retry, Locate or Create new. Never create a brain over this path.`,
  }
}

async function resolveSaved(
  fs: BrainFs,
  options: FindBrainOptions,
): Promise<FindBrainResult | null> {
  const { probes, agree } = await probeSaved(fs, options)
  const valid = probes.filter((p): p is Valid => p.state === 'valid')
  const down = probes.find(
    (p): p is Extract<Probe, { state: 'unavailable' }> =>
      p.state === 'unavailable' && (p.source === 'settings' || valid.length === 0),
  )
  if (down !== undefined) return unavailableResult(down)
  const [first, second] = valid
  if (first !== undefined && second !== undefined) return chooseBetween(fs, options, first, second)
  if (first === undefined) return null
  const reason = agree ? 'Settings and the locator agree.' : `Found through ${first.source}.`
  return found(fs, options, first, reason)
}

async function resolveScan(fs: BrainFs, options: FindBrainOptions): Promise<FindBrainResult> {
  const { brains, folders } = await scanForCandidates(
    fs,
    options.scanRoots,
    options.scanDepth ?? DEFAULT_SCAN_DEPTH,
  )
  const [only] = brains
  if (only !== undefined && brains.length === 1)
    return found(fs, options, { ...only, source: 'scan' }, 'Found by scanning for a marker.')
  if (only === undefined && folders.length === 0)
    return { status: 'none', reason: 'No brain found in settings, the locator or the scan.' }
  return {
    status: 'choose',
    why: only === undefined ? 'folders-found' : 'multiple-found',
    candidates: brains,
    folders,
    reason:
      only === undefined
        ? 'The scan found note folders that could be a brain; let the user pick.'
        : 'The scan found several brains; let the user pick.',
  }
}

/** The finding order of `06` §3.1 with the mismatch table of §3.2. It reads; it never writes. */
export async function findBrain(options: FindBrainOptions): Promise<FindBrainResult> {
  const fs = options.fs ?? nodeBrainFs
  return (await resolveSaved(fs, options)) ?? resolveScan(fs, options)
}
