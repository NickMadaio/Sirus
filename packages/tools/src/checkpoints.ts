import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { z } from 'zod'
import { SirusError } from '@sirus/contracts'
import { errnoCode } from './context.js'

const EntrySchema = z.strictObject({
  seq: z.number().int().nonnegative(),
  order: z.number().int().nonnegative(),
  /** `write` covers create, overwrite and edit; `delete` is a move to the trash. */
  action: z.enum(['write', 'delete']),
  path: z.string(),
  /** Whether the path existed before the change. */
  existed: z.boolean(),
  /** The original bytes' blob file, when the original was a file. */
  blob: z.string().optional(),
  /** Where a deleted path went. */
  trashPath: z.string().optional(),
})

export type CheckpointEntry = z.infer<typeof EntrySchema>

export interface CheckpointSummary {
  readonly turnId: string
  readonly entries: number
  readonly paths: readonly string[]
  readonly order: number
}

export interface UndoResult {
  readonly turnId: string
  readonly restored: readonly string[]
}

export interface CheckpointStore {
  /** Save a path's current state before it is written. Call this first, every time. */
  snapshot(turnId: string, path: string): Promise<CheckpointEntry>
  /** Record a delete (a move to `trashPath`) before it happens. */
  snapshotDelete(turnId: string, path: string, trashPath: string): Promise<CheckpointEntry>
  /** Restore a turn's changes in reverse order. Defaults to the most recent turn. */
  undo(turnId?: string): Promise<UndoResult>
  list(): Promise<readonly CheckpointSummary[]>
}

const entryFile = (seq: number): string => `${String(seq).padStart(6, '0')}.json`
const blobFile = (seq: number): string => `${String(seq).padStart(6, '0')}.blob`

async function readEntries(turnDir: string): Promise<readonly CheckpointEntry[]> {
  const names = (await readdir(turnDir).catch(() => [])).filter((n) => n.endsWith('.json'))
  const entries = await Promise.all(
    names
      .sort()
      .map(async (name) =>
        EntrySchema.parse(JSON.parse(await readFile(join(turnDir, name), 'utf8'))),
      ),
  )
  return entries
}

async function readFileIfExists(path: string): Promise<Buffer | undefined> {
  try {
    return await readFile(path)
  } catch (error) {
    if (['ENOENT', 'EISDIR'].includes(errnoCode(error) ?? '')) return undefined
    throw error
  }
}

async function moveBack(from: string, to: string): Promise<void> {
  await mkdir(dirname(to), { recursive: true })
  await rename(from, to)
}

async function restoreEntry(turnDir: string, entry: CheckpointEntry): Promise<void> {
  if (entry.action === 'write' && !entry.existed) {
    await rm(entry.path, { force: true })
    return
  }
  if (entry.blob !== undefined) {
    await mkdir(dirname(entry.path), { recursive: true })
    await writeFile(entry.path, await readFile(join(turnDir, entry.blob)))
    if (entry.trashPath !== undefined) await rm(entry.trashPath, { force: true, recursive: true })
    return
  }
  if (entry.trashPath !== undefined) await moveBack(entry.trashPath, entry.path)
}

/** A checkpoint store under `dir`: `<dir>/<turnId>/<seq>.json` plus `<seq>.blob`. */
export function createCheckpointStore(dir: string): CheckpointStore {
  let counter: number | undefined

  async function nextOrder(): Promise<number> {
    if (counter === undefined) {
      const summaries = await list()
      counter = summaries.reduce((max, s) => Math.max(max, s.order), 0)
    }
    counter += 1
    return counter
  }

  async function turnIds(): Promise<readonly string[]> {
    return (await readdir(dir, { withFileTypes: true }).catch(() => []))
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
  }

  async function list(): Promise<readonly CheckpointSummary[]> {
    const summaries: CheckpointSummary[] = []
    for (const turnId of await turnIds()) {
      const entries = await readEntries(join(dir, turnId))
      if (entries.length === 0) continue
      summaries.push({
        turnId,
        entries: entries.length,
        paths: entries.map((e) => e.path),
        order: Math.max(...entries.map((e) => e.order)),
      })
    }
    return summaries.sort((a, b) => a.order - b.order)
  }

  async function record(
    turnId: string,
    path: string,
    action: CheckpointEntry['action'],
    trashPath?: string,
  ): Promise<CheckpointEntry> {
    if (turnId === '' || /[\\/]/.test(turnId) || turnId.startsWith('.')) {
      throw new SirusError('validation', `Invalid turn id for a checkpoint: "${turnId}"`)
    }
    const turnDir = join(dir, turnId)
    await mkdir(turnDir, { recursive: true })
    const seq = (await readEntries(turnDir)).length
    const bytes = await readFileIfExists(path)
    const isDir =
      bytes === undefined &&
      (await stat(path).then(
        (s) => s.isDirectory(),
        () => false,
      ))
    const base = {
      seq,
      order: await nextOrder(),
      action,
      path,
      existed: bytes !== undefined || isDir,
    }
    const entry: CheckpointEntry = {
      ...base,
      ...(bytes === undefined ? {} : { blob: blobFile(seq) }),
      ...(trashPath === undefined ? {} : { trashPath }),
    }
    if (bytes !== undefined) await writeFile(join(turnDir, blobFile(seq)), bytes)
    await writeFile(join(turnDir, entryFile(seq)), JSON.stringify(entry))
    return entry
  }

  async function undo(turnId?: string): Promise<UndoResult> {
    const target = turnId ?? (await list()).at(-1)?.turnId
    if (target === undefined) throw new SirusError('validation', 'Nothing to undo.')
    const turnDir = join(dir, target)
    const entries = await readEntries(turnDir)
    if (entries.length === 0)
      throw new SirusError('validation', `No checkpoints for turn "${target}".`)
    const restored: string[] = []
    for (const entry of [...entries].reverse()) {
      await restoreEntry(turnDir, entry)
      restored.push(entry.path)
    }
    await rm(turnDir, { recursive: true, force: true })
    return { turnId: target, restored }
  }

  return {
    snapshot: (turnId, path) => record(turnId, path, 'write'),
    snapshotDelete: (turnId, path, trashPath) => record(turnId, path, 'delete', trashPath),
    undo,
    list,
  }
}
