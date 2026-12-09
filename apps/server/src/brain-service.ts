import { join } from 'node:path'
import type {
  BrainNote,
  BrainNoteItem,
  BrainNotes,
  BrainNotesQuery,
  BrainSummary,
} from '@sirus/app-api'
import { SirusError } from '@sirus/contracts'
import {
  createBrainIndex,
  createBrainReader,
  nodeBrainFs,
  openBrain,
  readMarker,
  type BrainIndex,
  type BrainReader,
} from '@sirus/memory'
import { HttpError } from './errors.js'
import type { SettingsStore } from './settings-store.js'

/** The read-only brain behind the app's Brain view. */
export interface BrainService {
  summary(): Promise<BrainSummary>
  notes(query: BrainNotesQuery): Promise<BrainNotes>
  note(path: string): Promise<BrainNote>
  backlinks(path: string): Promise<BrainNotes>
  close(): void
}

export interface BrainServiceOptions {
  readonly settings: SettingsStore
  /** The core's data folder; the viewer's search index lives in it, never in the brain. */
  readonly dataDir: string
}

const DEFAULT_LIMIT = 200
const NO_BRAIN = 'No brain is set up yet. Run setup to create or choose one.'

interface Open {
  readonly root: string
  readonly reader: BrainReader
  readonly index: BrainIndex
  readonly readOnly: boolean
}

function describeUnreadable(read: Awaited<ReturnType<typeof readMarker>>): string {
  if (read.kind === 'missing') return 'That folder is not a SIRUS brain (no .brain/brain.json).'
  if (read.kind === 'invalid') return `That folder's brain marker is not valid: ${read.reason}`
  if (read.kind === 'unreadable') return `That folder can't be read right now: ${read.reason}`
  return ''
}

const toItem = (entry: {
  readonly path: string
  readonly title: string
  readonly modifiedMs?: number
  readonly snippet?: string
}): BrainNoteItem => ({
  path: entry.path,
  title: entry.title,
  ...(entry.snippet === undefined ? {} : { snippet: entry.snippet }),
  ...(entry.modifiedMs === undefined ? {} : { modifiedMs: entry.modifiedMs }),
})

/** Paths that leave the brain are a refusal, not a server fault. */
async function guarded<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work()
  } catch (error) {
    if (error instanceof SirusError && error.code === 'policy_denied') {
      throw new HttpError(403, 'outside_brain', error.message)
    }
    throw error
  }
}

export function createBrainService(options: BrainServiceOptions): BrainService {
  let current: Open | undefined

  const closeCurrent = (): void => {
    current?.index.close()
    current = undefined
  }

  async function open(): Promise<Open | { readonly unavailable: BrainSummary }> {
    const root = (await options.settings.load()).brainPath
    if (root === undefined || root.trim() === '') {
      closeCurrent()
      return { unavailable: { available: false, reason: NO_BRAIN } }
    }
    if (current?.root === root) return current
    closeCurrent()
    const read = await readMarker(nodeBrainFs, root)
    if (read.kind !== 'ok') {
      return { unavailable: { available: false, path: root, reason: describeUnreadable(read) } }
    }
    const handle = await openBrain(nodeBrainFs, root, read.marker)
    const index = createBrainIndex({ dbPath: join(options.dataDir, 'brain-viewer', 'index.db') })
    current = { root, index, reader: createBrainReader({ root, index }), readOnly: handle.readOnly }
    return current
  }

  async function need(): Promise<Open> {
    const opened = await open()
    if ('unavailable' in opened) {
      const { unavailable } = opened
      throw new HttpError(409, 'no_brain', unavailable.available ? NO_BRAIN : unavailable.reason)
    }
    return opened
  }

  return {
    async summary() {
      const opened = await open()
      if ('unavailable' in opened) return opened.unavailable
      const { noteCount } = await opened.reader.info()
      return { available: true, path: opened.root, noteCount, readOnly: opened.readOnly }
    },
    async notes({ q, limit }) {
      const { reader } = await need()
      const max = limit ?? DEFAULT_LIMIT
      const query = q?.trim() ?? ''
      const found = query === '' ? await reader.list() : await reader.search(query, max)
      return { notes: found.slice(0, max).map(toItem) }
    },
    note: (path) =>
      guarded(async () => {
        const note = await (await need()).reader.read(path)
        if (note === null) throw new HttpError(404, 'not_found', `No note at ${path}.`)
        return { ...note, tags: [...note.tags], links: [...note.links] }
      }),
    backlinks: (path) =>
      guarded(async () => ({
        notes: (await (await need()).reader.backlinks(path)).map(toItem),
      })),
    close: closeCurrent,
  }
}
