import path from 'node:path'
import type { BrainFs } from './brain-fs.js'
import { BRAIN_DIR, WRITER_VERSION, type BrainMarker } from './marker.js'

export type ReadOnlyReason = 'newer-min-writer-version' | 'folder-read-only'

/** An opened brain. A read-only handle never writes; the note writer refuses. */
export interface BrainHandle {
  readonly root: string
  readonly marker: BrainMarker
  readonly readOnly: boolean
  readonly readOnlyReason?: ReadOnlyReason
}

export interface OpenOptions {
  readonly writerVersion?: number
}

/** Decide whether this app may write to the brain at `root`. */
export async function openBrain(
  fs: BrainFs,
  root: string,
  marker: BrainMarker,
  options: OpenOptions = {},
): Promise<BrainHandle> {
  const writerVersion = options.writerVersion ?? WRITER_VERSION
  if (marker.minWriterVersion > writerVersion) {
    return { root, marker, readOnly: true, readOnlyReason: 'newer-min-writer-version' }
  }
  const writable = (await fs.isWritable(root)) && (await fs.isWritable(path.join(root, BRAIN_DIR)))
  return writable
    ? { root, marker, readOnly: false }
    : { root, marker, readOnly: true, readOnlyReason: 'folder-read-only' }
}
