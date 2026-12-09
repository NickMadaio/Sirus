import path from 'node:path'
import type { BrainFs } from './brain-fs.js'
import { BRAIN_DIR, readMarker, type BrainMarker } from './marker.js'

export const DEFAULT_SCAN_DEPTH = 2
const SKIPPED = new Set(['node_modules', 'library'])
const NOTE_COUNT_CAP = 5000

export interface BrainCandidate {
  readonly root: string
  readonly marker: BrainMarker
  readonly lastModifiedMs: number
  readonly noteCount: number
}

function skipDirectory(name: string): boolean {
  if (SKIPPED.has(name.toLowerCase())) return true
  // Hidden folders (trash, backups, caches) are skipped; `.brain` itself is never descended into.
  return name.startsWith('.') && name !== BRAIN_DIR
}

async function countNotes(fs: BrainFs, dir: string, budget: { left: number }): Promise<number> {
  if (budget.left <= 0) return 0
  const entries = await fs.readdir(dir).catch(() => [])
  let count = 0
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue
    if (entry.isDirectory) count += await countNotes(fs, path.join(dir, entry.name), budget)
    else if (entry.name.endsWith('.md')) {
      count += 1
      budget.left -= 1
    }
  }
  return count
}

export async function describeCandidate(
  fs: BrainFs,
  root: string,
  marker: BrainMarker,
): Promise<BrainCandidate> {
  const stat = await fs.stat(root)
  const noteCount = await countNotes(fs, root, { left: NOTE_COUNT_CAP })
  return { root, marker, lastModifiedMs: stat?.mtimeMs ?? 0, noteCount }
}

async function scanDir(
  fs: BrainFs,
  dir: string,
  depth: number,
  found: Map<string, BrainMarker>,
): Promise<void> {
  const read = await readMarker(fs, dir)
  if (read.kind === 'ok') {
    found.set(dir, read.marker)
    return
  }
  if (depth <= 0) return
  const entries = await fs.readdir(dir).catch(() => [])
  for (const entry of entries) {
    if (entry.isDirectory && !skipDirectory(entry.name)) {
      await scanDir(fs, path.join(dir, entry.name), depth - 1, found)
    }
  }
}

/** Look for brain markers under `roots`, `depth` levels down. Hidden and `node_modules` folders are skipped. */
export async function scanForBrains(
  fs: BrainFs,
  roots: readonly string[],
  depth: number = DEFAULT_SCAN_DEPTH,
): Promise<readonly BrainCandidate[]> {
  const found = new Map<string, BrainMarker>()
  for (const root of roots) {
    if ((await fs.stat(root))?.isDirectory === true)
      await scanDir(fs, path.resolve(root), depth, found)
  }
  return Promise.all([...found].map(([root, marker]) => describeCandidate(fs, root, marker)))
}
