import { toIsoTimestamp, type Clock } from '@sirus/contracts'
import { nodeBrainFs, type BrainFs } from './brain-fs.js'
import { readLocator, writeLocator } from './locator.js'
import { readMarker, writeMarker, type BrainMarker } from './marker.js'

export interface RecordDeps {
  /** The shared locator file; when absent the locator is not touched. */
  readonly locatorFile?: string
  readonly clock: Clock
  readonly app: string
  readonly fs?: BrainFs
}

export type LocatorOutcome = 'written' | 'kept-existing' | 'skipped' | 'failed'

/**
 * Save the brain's place in the shared locator. Without `replace`, an entry that already points at
 * a valid brain is left alone, so the app installed first keeps telling the others where it is.
 */
export async function recordLocator(
  root: string,
  marker: BrainMarker,
  deps: RecordDeps,
  replace: boolean,
): Promise<LocatorOutcome> {
  if (deps.locatorFile === undefined) return 'skipped'
  try {
    const existing = await readLocator(deps.locatorFile)
    if (existing !== null && !replace) {
      const other = await readMarker(deps.fs ?? nodeBrainFs, existing.path)
      if (other.kind === 'ok') return 'kept-existing'
    }
    const updatedAt = toIsoTimestamp(deps.clock.now())
    await writeLocator(deps.locatorFile, {
      path: root,
      brainId: marker.id,
      updatedBy: deps.app,
      updatedAt,
    })
    return 'written'
  } catch {
    return 'failed'
  }
}

/** Update `lastSeenPath` in the marker (only when it changed). */
export async function recordSeen(root: string, marker: BrainMarker): Promise<BrainMarker> {
  if (marker.lastSeenPath === root) return marker
  const next = { ...marker, lastSeenPath: root }
  await writeMarker(root, next)
  return next
}
