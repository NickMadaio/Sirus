import { basename } from 'node:path'
import type { SetupBrainFind } from '@sirus/app-api'
import type { BrainCandidate, VaultCandidate } from '@sirus/memory'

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

function fromVault(vault: VaultCandidate): Candidate {
  return {
    path: vault.root,
    kind: 'vault',
    name: brainDisplayName(undefined, vault.root),
    noteCount: vault.noteCount,
    lastModifiedMs: vault.lastModifiedMs,
  }
}

/** Marked brains first, then unmarked vaults; each group newest first. */
export function toCandidates(
  brains: readonly BrainCandidate[],
  vaults: readonly VaultCandidate[],
): Candidate[] {
  const newest = (a: Candidate, b: Candidate): number => b.lastModifiedMs - a.lastModifiedMs
  return [...brains.map(fromBrain).sort(newest), ...vaults.map(fromVault).sort(newest)]
}
