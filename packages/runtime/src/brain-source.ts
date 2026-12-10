import { createNoteWriter, nodeBrainFs, openBrain, readMarker } from '@sirus/memory'
import type { Clock } from '@sirus/contracts'
import type { BrainAccess } from './session-memory.js'

export interface BrainSourceOptions {
  /** The brain's folder as the user has chosen it now, or undefined when there is none. */
  readonly readPath: () => Promise<string | undefined>
  readonly clock?: Clock
}

/**
 * Finds the user's brain each time it is asked, so a brain chosen (or changed) after the core was
 * built is used by the next turn. A folder that is not a brain, or cannot be read, gives
 * `undefined`: no memory tools, and no error for the chat. The opened brain is kept until the
 * path changes.
 */
export function createBrainSource(
  options: BrainSourceOptions,
): () => Promise<BrainAccess | undefined> {
  let current: { readonly root: string; readonly access: BrainAccess } | undefined
  return async () => {
    const root = (await options.readPath().catch(() => undefined))?.trim()
    if (root === undefined || root === '') return undefined
    if (current?.root === root && !current.access.brain.readOnly) return current.access
    const read = await readMarker(nodeBrainFs, root)
    if (read.kind !== 'ok') return undefined
    const brain = await openBrain(nodeBrainFs, root, read.marker)
    const access: BrainAccess = {
      brain,
      writer: createNoteWriter({
        brain,
        author: 'sirus',
        ...(options.clock === undefined ? {} : { clock: options.clock }),
      }),
    }
    current = { root, access }
    return access
  }
}
