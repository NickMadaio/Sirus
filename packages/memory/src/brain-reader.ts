import { promises as fsp } from 'node:fs'
import path from 'node:path'
import type { BrainIndex, NoteEntry } from './brain-index.js'
import { getTags, parseNote } from './frontmatter.js'
import { extractLinks } from './links.js'
import { confirmInside, resolveNotePath } from './note-path.js'
import { listHeadings } from './sections.js'

/** The most of a note's body handed to a viewer. */
export const MAX_VIEW_CHARS = 200_000
/** The most bytes of a note ever read from disk for a viewer. */
export const MAX_READ_BYTES = 5 * 1024 * 1024

export interface BrainSearchHit {
  readonly path: string
  readonly title: string
  readonly snippet: string
}

export interface NoteLink {
  /** The link target, lower-cased with no alias, heading or `.md`. */
  readonly target: string
  /** The note it points to, or null when no such note exists. */
  readonly path: string | null
}

export interface NoteView {
  readonly path: string
  readonly title: string
  readonly tags: readonly string[]
  /** The note without its frontmatter. Untrusted Markdown. */
  readonly body: string
  readonly truncated: boolean
  readonly modifiedMs: number
  readonly links: readonly NoteLink[]
}

export interface BrainReader {
  info(): Promise<{ readonly noteCount: number }>
  list(): Promise<readonly NoteEntry[]>
  search(query: string, limit?: number): Promise<readonly BrainSearchHit[]>
  /** `null` when there is no such note; throws when the path leaves the brain. */
  read(notePath: string): Promise<NoteView | null>
  backlinks(notePath: string): Promise<readonly NoteEntry[]>
}

export interface BrainReaderOptions {
  readonly root: string
  readonly index: BrainIndex
  /** The least time between two scans of the folder. Default 2 s. */
  readonly minSyncGapMs?: number
  readonly now?: () => number
}

const DEFAULT_SYNC_GAP_MS = 2000

/** Resolve `[[target]]` the way Obsidian does: a full path first, else the note's name. */
function resolver(entries: readonly NoteEntry[]): (target: string) => string | null {
  const byPath = new Map<string, string>()
  const byName = new Map<string, string>()
  for (const entry of entries) {
    const full = entry.path.replace(/\.md$/i, '').toLowerCase()
    byPath.set(full, entry.path)
    const name = full.split('/').pop() ?? full
    const known = byName.get(name)
    // The shortest path wins a shared name; ties go to the one that sorts first.
    if (known === undefined || entry.path.length < known.length) byName.set(name, entry.path)
  }
  return (target) => byPath.get(target) ?? byName.get(target.split('/').pop() ?? target) ?? null
}

/** At most `MAX_READ_BYTES` of the file, read through one handle (never the whole of a big file). */
async function readPrefix(file: string, size: number): Promise<string> {
  const handle = await fsp.open(file, 'r')
  try {
    const buffer = Buffer.alloc(Math.min(size, MAX_READ_BYTES))
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0)
    return buffer.toString('utf8', 0, bytesRead)
  } finally {
    await handle.close()
  }
}

export function createBrainReader(options: BrainReaderOptions): BrainReader {
  const { root, index } = options
  const gap = options.minSyncGapMs ?? DEFAULT_SYNC_GAP_MS
  const now = options.now ?? Date.now
  let lastSync = Number.NEGATIVE_INFINITY

  async function entries(): Promise<readonly NoteEntry[]> {
    if (now() - lastSync >= gap) {
      lastSync = now()
      await index.sync(root)
    }
    return index.list()
  }

  async function read(notePath: string): Promise<NoteView | null> {
    const resolved = await resolveNotePath(root, notePath)
    if (!resolved.rel.toLowerCase().endsWith('.md')) return null
    const stat = await fsp.stat(resolved.abs).catch(() => null)
    if (!stat?.isFile()) return null
    const real = await confirmInside(root, resolved.abs)
    const text = await readPrefix(real, stat.size)
    const parsed = parseNote(text)
    const resolve = resolver(await entries())
    const heading = listHeadings(parsed.body).find((h) => h.level === 1)
    return {
      path: resolved.rel,
      title: heading?.text ?? path.posix.basename(resolved.rel, '.md'),
      tags: getTags(parsed),
      body: parsed.body.slice(0, MAX_VIEW_CHARS),
      truncated: stat.size > MAX_READ_BYTES || parsed.body.length > MAX_VIEW_CHARS,
      modifiedMs: stat.mtimeMs,
      links: extractLinks(text).map((target) => ({ target, path: resolve(target) })),
    }
  }

  return {
    info: async () => ({ noteCount: (await entries()).length }),
    list: entries,
    async search(query, limit = 30) {
      await entries()
      return index.search(query, limit).map((hit) => ({
        path: hit.path,
        title: hit.title,
        snippet: hit.snippet.replaceAll('\n', ' ').replace(/[[\]]/g, ''),
      }))
    },
    read,
    async backlinks(notePath) {
      const resolved = await resolveNotePath(root, notePath)
      const all = await entries()
      const sources = new Set(index.backlinks(resolved.rel))
      return all
        .filter((entry) => sources.has(entry.path))
        .sort((a, b) => a.path.localeCompare(b.path))
    },
  }
}
