import path from 'node:path'
import { promises as fsp } from 'node:fs'

export type ConflictKind = 'syncthing' | 'dropbox' | 'numbered'

const SYNCTHING = /\.sync-conflict-/i
const DROPBOX = /\(.*conflicted copy.*\)/i
/** iCloud "Name 2.md"; Dropbox, Windows and others "Name (1).md". */
const NUMBERED = /^(.+?)(?: \d+| \(\d+\))(\.[^.]+)$/

/** A copy whose name alone says it is one; the numbered kind also needs its original (see below). */
export function conflictKindByName(fileName: string): ConflictKind | null {
  if (SYNCTHING.test(fileName)) return 'syncthing'
  if (DROPBOX.test(fileName)) return 'dropbox'
  return null
}

/**
 * Is this file a sync conflict copy? " 2.md" and "(1).md" also fit ordinary names such as
 * "Chapter 2.md", so those count only when the un-numbered original sits beside them.
 */
export async function detectConflictCopy(file: string): Promise<ConflictKind | null> {
  const name = path.basename(file)
  const byName = conflictKindByName(name)
  if (byName !== null) return byName
  const match = NUMBERED.exec(name)
  if (match?.[1] === undefined || match[2] === undefined) return null
  const original = path.join(path.dirname(file), `${match[1]}${match[2]}`)
  const exists = await fsp.stat(original).then(
    () => true,
    () => false,
  )
  return exists ? 'numbered' : null
}
