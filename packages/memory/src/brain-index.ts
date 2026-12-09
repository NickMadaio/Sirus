import { DatabaseSync } from 'node:sqlite'
import { mkdirSync, promises as fsp } from 'node:fs'
import path from 'node:path'
import { getTags, parseNote } from './frontmatter.js'
import { extractLinks } from './links.js'
import { listHeadings } from './sections.js'

export interface SearchHit {
  readonly path: string
  readonly title: string
  readonly snippet: string
  /** bm25 score; lower is better, so results are already ordered best first. */
  readonly score: number
}

export interface NoteEntry {
  readonly path: string
  readonly title: string
  readonly modifiedMs: number
}

export interface SyncReport {
  readonly added: number
  readonly updated: number
  readonly removed: number
  readonly unchanged: number
}

export interface BrainIndex {
  /** Bring the index up to date with the notes under `root` (by mtime and size). */
  sync(root: string): Promise<SyncReport>
  search(query: string, limit?: number): readonly SearchHit[]
  /** Notes that link to `notePath`. */
  backlinks(notePath: string): readonly string[]
  /** Every indexed note, most recently changed first. */
  list(): readonly NoteEntry[]
  close(): void
}

const STOPWORDS = new Set([
  'the',
  'a',
  'an',
  'we',
  'that',
  'of',
  'to',
  'and',
  'is',
  'it',
  'in',
  'on',
  'for',
  'our',
  'my',
  'i',
  'was',
  'were',
  'did',
  'do',
])
const SKIPPED_DIRS = new Set(['node_modules', 'library'])

const SCHEMA = `
CREATE TABLE IF NOT EXISTS files (path TEXT PRIMARY KEY, mtime_ms REAL NOT NULL, size INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS links (source TEXT NOT NULL, target TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS links_target ON links (target);
CREATE INDEX IF NOT EXISTS links_source ON links (source);
CREATE VIRTUAL TABLE IF NOT EXISTS notes USING fts5(
  path, title, headings, body, tags, tokenize = 'porter unicode61'
);`

/** Turn free text into an OR query so a rambling question still matches; bm25 ranks the rest. */
export function toMatchQuery(query: string): string | null {
  const words = query.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []
  const useful = words.filter((word) => !STOPWORDS.has(word))
  const chosen = useful.length > 0 ? useful : words
  return chosen.length === 0 ? null : chosen.map((word) => `"${word}"*`).join(' OR ')
}

async function listNotes(root: string, dir = root): Promise<readonly string[]> {
  const entries = await fsp.readdir(dir, { withFileTypes: true }).catch(() => [])
  const nested = await Promise.all(
    entries.map(async (entry) => {
      const full = path.join(dir, entry.name)
      // A link could point outside the brain; it is never followed or indexed.
      if (entry.isSymbolicLink()) return []
      if (entry.isDirectory()) {
        const skip = entry.name.startsWith('.') || SKIPPED_DIRS.has(entry.name.toLowerCase())
        return skip ? [] : listNotes(root, full)
      }
      return entry.name.endsWith('.md') && !entry.name.startsWith('.')
        ? [path.relative(root, full).split(path.sep).join('/')]
        : []
    }),
  )
  return nested.flat()
}

function titleOf(rel: string, body: string): string {
  const h1 = listHeadings(body).find((heading) => heading.level === 1)
  return h1?.text ?? path.posix.basename(rel, '.md')
}

export function createBrainIndex(options: { readonly dbPath: string }): BrainIndex {
  if (options.dbPath !== ':memory:') mkdirSync(path.dirname(options.dbPath), { recursive: true })
  const db = new DatabaseSync(options.dbPath)
  db.exec(SCHEMA)

  const upsert = (rel: string, text: string, mtimeMs: number, size: number): void => {
    const parsed = parseNote(text)
    const headings = listHeadings(parsed.body)
      .map((heading) => heading.text)
      .join('\n')
    const tags = getTags(parsed).join(' ')
    db.prepare('DELETE FROM notes WHERE path = ?').run(rel)
    db.prepare('INSERT INTO notes (path, title, headings, body, tags) VALUES (?, ?, ?, ?, ?)').run(
      rel,
      titleOf(rel, parsed.body),
      headings,
      parsed.body,
      tags,
    )
    db.prepare('DELETE FROM links WHERE source = ?').run(rel)
    for (const target of extractLinks(text)) {
      db.prepare('INSERT INTO links (source, target) VALUES (?, ?)').run(rel, target)
    }
    db.prepare('INSERT OR REPLACE INTO files (path, mtime_ms, size) VALUES (?, ?, ?)').run(
      rel,
      mtimeMs,
      size,
    )
  }

  const remove = (rel: string): void => {
    for (const table of ['notes', 'files'])
      db.prepare(`DELETE FROM ${table} WHERE path = ?`).run(rel)
    db.prepare('DELETE FROM links WHERE source = ?').run(rel)
  }

  return {
    async sync(root) {
      const known = new Map(
        (
          db.prepare('SELECT path, mtime_ms, size FROM files').all() as unknown as {
            path: string
            mtime_ms: number
            size: number
          }[]
        ).map((r) => [r.path, r]),
      )
      const present = await listNotes(root)
      let added = 0,
        updated = 0,
        unchanged = 0
      for (const rel of present) {
        const stat = await fsp.stat(path.join(root, rel)).catch(() => null)
        if (stat === null) continue
        const old = known.get(rel)
        if (old?.mtime_ms === stat.mtimeMs && old.size === stat.size) {
          unchanged += 1
          continue
        }
        const text = await fsp.readFile(path.join(root, rel), 'utf8').catch(() => null)
        if (text === null) continue
        upsert(rel, text, stat.mtimeMs, stat.size)
        if (old === undefined) added += 1
        else updated += 1
      }
      const live = new Set(present)
      const gone = [...known.keys()].filter((rel) => !live.has(rel))
      gone.forEach(remove)
      return { added, updated, removed: gone.length, unchanged }
    },
    search(query, limit = 5) {
      const match = toMatchQuery(query)
      if (match === null) return []
      const rows = db
        .prepare(
          `SELECT path, title, snippet(notes, 3, '[', ']', '...', 24) AS snippet,
                  bm25(notes, 2.0, 10.0, 5.0, 1.0, 3.0) AS score
           FROM notes WHERE notes MATCH ? ORDER BY score LIMIT ?`,
        )
        .all(match, limit) as unknown as SearchHit[]
      return rows.map((row) => ({
        path: row.path,
        title: row.title,
        snippet: row.snippet,
        score: row.score,
      }))
    },
    backlinks(notePath) {
      const rel = notePath.replace(/\.md$/i, '').toLowerCase()
      const name = rel.split('/').pop() ?? rel
      const rows = db
        .prepare(
          'SELECT DISTINCT source FROM links WHERE target IN (?, ?) AND source != ? ORDER BY source',
        )
        .all(rel, name, notePath) as unknown as { source: string }[]
      return rows.map((row) => row.source)
    },
    list() {
      const rows = db
        .prepare(
          `SELECT n.path AS path, n.title AS title, f.mtime_ms AS modifiedMs
           FROM notes n JOIN files f ON f.path = n.path ORDER BY f.mtime_ms DESC, n.path`,
        )
        .all() as unknown as NoteEntry[]
      return rows.map((row) => ({
        path: row.path,
        title: row.title,
        modifiedMs: row.modifiedMs,
      }))
    },
    close() {
      db.close()
    },
  }
}
