import { join } from 'node:path'
import type { ToolDefinition } from '@sirus/contracts'
import { createBrainIndex, createMemoryTools, type BrainIndex } from '@sirus/memory'
import type { BrainAccess } from './session-memory.js'

/** The brain tools that only read. A read-only brain offers nothing else. */
const READING_TOOLS: ReadonlySet<string> = new Set(['recall', 'read_note'])

export interface MemoryKitOptions {
  /** A brain that is always there (tests, the command line). */
  readonly brain?: BrainAccess | undefined
  /** Finds the user's brain when a turn starts (the server follows the setting). */
  readonly brainSource?: (() => Promise<BrainAccess | undefined>) | undefined
  readonly dataDir: string
  /** Where the search index lives. Default: inside the data folder, never inside the brain. */
  readonly indexPath?: string
}

export interface MemoryKit {
  /** The memory tools for a turn: none when there is no brain. Never throws. */
  tools(): Promise<readonly ToolDefinition[]>
  close(): void
}

/**
 * The brain's tools (`recall`, `read_note`, `remember`, `update_note`), made when a turn starts
 * and only when a brain can be found. `remember` and `update_note` are in the Confirm tier, so the
 * policy asks the user before either writes. A read-only brain gets the two reading tools.
 */
export function createMemoryKit(options: MemoryKitOptions): MemoryKit {
  let index: BrainIndex | undefined
  let made: { readonly access: BrainAccess; readonly tools: readonly ToolDefinition[] } | undefined
  const indexFor = (): BrainIndex => {
    index ??= createBrainIndex({
      dbPath: options.indexPath ?? join(options.dataDir, 'brain-tools', 'index.db'),
    })
    return index
  }
  return {
    async tools() {
      try {
        const access = (await options.brainSource?.()) ?? options.brain
        if (access === undefined) return []
        if (made?.access.brain.root === access.brain.root && made.access === access) {
          return made.tools
        }
        const all = createMemoryTools({
          brain: access.brain,
          writer: access.writer,
          index: indexFor(),
        })
        const tools = access.brain.readOnly
          ? all.filter((tool) => READING_TOOLS.has(tool.spec.name))
          : all
        made = { access, tools }
        return tools
      } catch {
        // A brain that cannot be opened must never stop a chat: the tools are just absent.
        return []
      }
    },
    close() {
      index?.close()
      index = undefined
      made = undefined
    },
  }
}
