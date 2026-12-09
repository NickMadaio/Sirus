import { hostname } from 'node:os'
import path from 'node:path'
import { promises as fsp } from 'node:fs'
import { systemClock, toIsoTimestamp, type Clock } from '@sirus/contracts'
import type { BrainHandle } from './brain-handle.js'
import { detectConflictCopy } from './conflict-copies.js'
import { atomicWriteFile, contentHash, errorCode, readTextIfExists, sleep } from './fs-util.js'
import { acquireLock, type LockOptions } from './locks.js'
import { BRAIN_DIR } from './marker.js'
import { resolveNotePath, type NotePath } from './note-path.js'
import { appendToLogBlock, replaceSection } from './sections.js'

export type WriteFailure =
  'conflict' | 'exists' | 'read-only' | 'conflict-copy' | 'locked' | 'missing-section'

export type WriteResult =
  | {
      readonly ok: true
      readonly path: string
      readonly hash: string
      readonly before: string | null
      readonly after: string
    }
  | { readonly ok: false; readonly reason: WriteFailure; readonly message: string }

export interface NoteSnapshot {
  readonly path: string
  readonly content: string
  readonly hash: string
}

export type TrashResult =
  | { readonly ok: true; readonly trashedTo: string }
  | { readonly ok: false; readonly reason: WriteFailure | 'missing'; readonly message: string }

export interface NoteWriterDeps {
  readonly brain: BrainHandle
  /** The author tag in log lines: `sirus`, `orion`. */
  readonly author?: string
  readonly host?: string
  readonly pid?: number
  readonly clock?: Clock
}

export interface SectionOptions {
  readonly createIfMissing?: boolean
  /**
   * The hash of the note this edit was planned against, or `null` if it did not exist. When set
   * and the note is different now, nothing is written and the result is a `conflict`.
   */
  readonly expectedHash?: string | null
}

export interface NoteWriter {
  read(rel: string): Promise<NoteSnapshot | null>
  /** Write a whole note. `expectedHash` is the hash from `read`, or `null` to create a new file. */
  write(rel: string, content: string, expectedHash: string | null): Promise<WriteResult>
  /** Add a timestamped line to the note's log block (made if absent), retrying on conflict. */
  appendLog(rel: string, entry: string, heading?: string): Promise<WriteResult>
  /** Replace the content under one heading and nothing else. */
  editSection(
    rel: string,
    heading: string,
    content: string,
    options?: SectionOptions,
  ): Promise<WriteResult>
  /** Move a note to `.brain/trash/`. Never deletes. */
  trash(rel: string): Promise<TrashResult>
}

const APPEND_ATTEMPTS = 40
const RETRYABLE: ReadonlySet<WriteFailure> = new Set(['conflict', 'locked', 'exists'])

function fail(reason: WriteFailure, message: string): WriteResult {
  return { ok: false, reason, message }
}

export function createNoteWriter(deps: NoteWriterDeps): NoteWriter {
  const { brain } = deps
  const clock = deps.clock ?? systemClock
  const author = deps.author ?? 'sirus'
  const lockBase = {
    locksDir: path.join(brain.root, BRAIN_DIR, 'locks'),
    host: deps.host ?? hostname(),
    pid: deps.pid ?? process.pid,
    clock,
  }

  /** Check the hash once more right before the rename, so a lock lost to a stale takeover still can't clobber. */
  async function commit(
    target: NotePath,
    after: string,
    expected: string | null,
  ): Promise<WriteResult> {
    const current = await readTextIfExists(target.abs)
    if (expected === null && current !== null)
      return fail('exists', `${target.rel} already exists.`)
    if (expected !== null && (current === null || contentHash(current) !== expected)) {
      return fail('conflict', `${target.rel} changed since it was read; nothing was written.`)
    }
    try {
      // A new note is created exclusively, so a file that appeared since the check above
      // (Obsidian, a sync client) is never replaced.
      await atomicWriteFile(target.abs, after, { exclusive: expected === null })
    } catch (error) {
      if (errorCode(error) === 'EEXIST') return fail('exists', `${target.rel} already exists.`)
      throw error
    }
    return { ok: true, path: target.rel, hash: contentHash(after), before: current, after }
  }

  async function guarded(
    rel: string,
    run: (target: NotePath) => Promise<WriteResult>,
  ): Promise<WriteResult> {
    if (brain.readOnly) return fail('read-only', 'The brain is read-only, so nothing was written.')
    const target = await resolveNotePath(brain.root, rel)
    if ((await detectConflictCopy(target.abs)) !== null) {
      return fail('conflict-copy', `${target.rel} is a sync conflict copy; resolve it by hand.`)
    }
    const lockOptions: LockOptions = { ...lockBase, note: target.rel }
    const lock = await acquireLock(lockOptions)
    if (lock === null) return fail('locked', `${target.rel} is locked by another writer.`)
    try {
      return await run(target)
    } finally {
      await lock.release()
    }
  }

  async function update(
    rel: string,
    transform: (current: string | null) => string | WriteResult,
  ): Promise<WriteResult> {
    return guarded(rel, async (target) => {
      const current = await readTextIfExists(target.abs)
      const next = transform(current)
      if (typeof next !== 'string') return next
      return commit(target, next, current === null ? null : contentHash(current))
    })
  }

  return {
    async read(rel) {
      const target = await resolveNotePath(brain.root, rel)
      const content = await readTextIfExists(target.abs)
      return content === null ? null : { path: target.rel, content, hash: contentHash(content) }
    },
    write: (rel, content, expectedHash) =>
      guarded(rel, (target) => commit(target, content, expectedHash)),
    async appendLog(rel, entry, heading) {
      const line = `- ${toIsoTimestamp(clock.now())} [${author}] ${entry.replaceAll(/\s*\r?\n\s*/g, ' ').trim()}`
      let last = fail('locked', 'not attempted')
      for (let attempt = 0; attempt < APPEND_ATTEMPTS; attempt += 1) {
        last = await update(rel, (current) => appendToLogBlock(current ?? '', line, heading))
        if (last.ok || !RETRYABLE.has(last.reason)) return last
        await sleep(2 + Math.floor(Math.random() * 8))
      }
      return last
    },
    editSection: (rel, heading, content, options = {}) =>
      update(rel, (current) => {
        const { expectedHash } = options
        if (
          expectedHash !== undefined &&
          (current === null ? null : contentHash(current)) !== expectedHash
        ) {
          return fail('conflict', `${rel} changed since you approved; nothing was written.`)
        }
        const edited = replaceSection(
          current ?? '',
          heading,
          content,
          options.createIfMissing === true,
        )
        return edited === null
          ? fail('missing-section', `No section "${heading}" in ${rel}.`)
          : edited.text
      }),
    async trash(rel) {
      if (brain.readOnly)
        return { ok: false, reason: 'read-only', message: 'The brain is read-only.' }
      const target = await resolveNotePath(brain.root, rel)
      if ((await readTextIfExists(target.abs)) === null) {
        return { ok: false, reason: 'missing', message: `${target.rel} does not exist.` }
      }
      const day = toIsoTimestamp(clock.now()).slice(0, 10)
      const dir = path.join(brain.root, BRAIN_DIR, 'trash', day)
      await fsp.mkdir(dir, { recursive: true })
      const name = target.rel.replaceAll('/', '__')
      const destination = await freeName(dir, name)
      await fsp.rename(target.abs, path.join(dir, destination))
      return { ok: true, trashedTo: path.posix.join(BRAIN_DIR, 'trash', day, destination) }
    },
  }
}

async function freeName(dir: string, name: string): Promise<string> {
  for (let n = 0; ; n += 1) {
    const candidate = n === 0 ? name : `${name}.${String(n)}`
    const taken = await fsp.stat(path.join(dir, candidate)).then(
      () => true,
      () => false,
    )
    if (!taken) return candidate
  }
}
