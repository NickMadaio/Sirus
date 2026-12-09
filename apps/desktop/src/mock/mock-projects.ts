import { AppApiError, type CreateProjectBody, type ProjectSummary } from '@sirus/app-api'
import type { SessionSummary } from '@sirus/app-api'
import { SEED_PROJECT_ROWS, type MockProjectRow } from './seed.js'

const DEMO_PARENT = '/Users/demo/SIRUS'
const NEEDS_YOU: ReadonlySet<string> = new Set(['waiting_input', 'waiting_approval'])

export interface MockProjectsDeps {
  readonly sessions: () => readonly SessionSummary[]
  /** Chats of a removed project move to General. */
  readonly moveToGeneral: (projectId: string) => void
  readonly nextId: (prefix: string) => string
}

export interface MockProjects {
  list(): readonly ProjectSummary[]
  create(body: CreateProjectBody): ProjectSummary
  rename(id: string, name: string): ProjectSummary
  remove(id: string): void
  /** Hear a project made or renamed; returns the unsubscribe. */
  onChanged(listener: (project: ProjectSummary) => void): () => void
  onRemoved(listener: (projectId: string) => void): () => void
}

const invalid = (message: string): AppApiError => new AppApiError('validation', message, 422)

function cleanName(raw: string): string {
  const name = raw.trim()
  if (name === '') throw invalid('Give the project a name.')
  if (/[/\\:]/.test(name) || name.includes('\0')) {
    throw invalid('A project name cannot contain / \\ : or NUL.')
  }
  if (name.startsWith('.')) throw invalid('A project name cannot start with a dot.')
  return name
}

const baseName = (path: string): string => path.split('/').filter(Boolean).pop() ?? path

/** An in-memory project list that follows the real rules closely enough for browser mode. */
export function createMockProjects(deps: MockProjectsDeps): MockProjects {
  let rows: readonly MockProjectRow[] = SEED_PROJECT_ROWS
  const changed = new Set<(project: ProjectSummary) => void>()
  const removed = new Set<(projectId: string) => void>()

  const summary = (row: MockProjectRow): ProjectSummary => {
    const mine = deps.sessions().filter((s) => s.projectId === row.id)
    return {
      ...row,
      sessionCount: mine.length,
      needsYou: mine.filter((s) => NEEDS_YOU.has(s.state)).length,
    }
  }
  const find = (id: string): MockProjectRow => {
    const row = rows.find((r) => r.id === id)
    if (row === undefined) throw new AppApiError('not_found', `No project ${id}`, 404)
    return row
  }
  const announce = (row: MockProjectRow): ProjectSummary => {
    const made = summary(row)
    for (const listener of changed) listener(made)
    return made
  }
  const folderFor = (body: CreateProjectBody): { folder: string; name: string } => {
    if (body.mode === 'select') {
      if (!body.folder.startsWith('/') || body.folder === '/') {
        throw invalid('Pick a folder of your own, as a full path.')
      }
      const folder = body.folder.replace(/\/+$/, '')
      return { folder, name: cleanName(body.name ?? baseName(folder)) }
    }
    const name = cleanName(body.name)
    return { folder: `${body.parent ?? DEMO_PARENT}/${name}`, name }
  }

  return {
    list: () => rows.map(summary),
    create(body) {
      const { folder, name } = folderFor(body)
      if (rows.some((r) => r.folder === folder)) throw invalid('That folder is already a project.')
      const row: MockProjectRow = { id: deps.nextId('proj'), name, folder, kind: 'folder' }
      rows = [...rows, row]
      return announce(row)
    },
    rename(id, name) {
      const row = find(id)
      if (row.kind === 'general') throw invalid('General keeps its name.')
      const next = { ...row, name: cleanName(name) }
      rows = rows.map((r) => (r.id === id ? next : r))
      return announce(next)
    },
    remove(id) {
      if (find(id).kind === 'general') throw invalid('General cannot be removed.')
      rows = rows.filter((r) => r.id !== id)
      deps.moveToGeneral(id)
      for (const listener of removed) listener(id)
    },
    onChanged(listener) {
      changed.add(listener)
      return () => changed.delete(listener)
    },
    onRemoved(listener) {
      removed.add(listener)
      return () => removed.delete(listener)
    },
  }
}
