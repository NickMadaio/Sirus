import { basename } from 'node:path'
import type { SetupBrainFind } from '@sirus/app-api'
import type { BrainCandidate, FolderCandidate } from '@sirus/memory'

type Candidate = SetupBrainFind['candidates'][number]

function titleCase(text: string): string {
  return text
    .split(/[\s_-]+/)
    .filter((word) => word !== '')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ')
}

function folderName(path: string): string {
  return basename(path.replace(/[\\/]+$/, '')) || path
}

/** "<Creator>'s brain" when a marker says who made it, else the folder's own name. */
export function brainDisplayName(createdBy: string | undefined, path: string): string {
  const creator = titleCase(createdBy?.trim() ?? '')
  return creator === '' ? folderName(path) : `${creator}'s brain`
}

function fromBrain(candidate: BrainCandidate): Candidate {
  return {
    path: candidate.root,
    id: candidate.marker.id,
    kind: 'brain',
    name: brainDisplayName(candidate.marker.createdBy, candidate.root),
    noteCount: candidate.noteCount,
    lastModifiedMs: candidate.lastModifiedMs,
  }
}

function fromFolder(folder: FolderCandidate): Candidate {
  return {
    path: folder.root,
    kind: 'folder',
    name: brainDisplayName(undefined, folder.root),
    noteCount: folder.noteCount,
    lastModifiedMs: folder.lastModifiedMs,
  }
}

/** Marked brains first, then unmarked folders; each group newest first. */
export function toCandidates(
  brains: readonly BrainCandidate[],
  folders: readonly FolderCandidate[],
): Candidate[] {
  const newest = (a: Candidate, b: Candidate): number => b.lastModifiedMs - a.lastModifiedMs
  return [...brains.map(fromBrain).sort(newest), ...folders.map(fromFolder).sort(newest)]
}
