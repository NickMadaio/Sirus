import { writeSessionNote, type BrainHandle, type NoteWriter } from '@sirus/memory'
import type { ArchiveRecord, CompactHooks, FlushBatch } from '@sirus/loop'
import type { SessionRecord } from './session-store.js'

/** A brain SIRUS may write to. Without one, compaction saves nothing to memory. */
export interface BrainAccess {
  readonly brain: BrainHandle
  readonly writer: NoteWriter
}

export type MemoryHooks = Pick<CompactHooks, 'flush' | 'archived'>

const LOG_HEADING = 'Compactions'
const MAX_ENTRY_CHARS = 1500
const NOTE_SUMMARY =
  'This chat grew long, so earlier turns were summarized to fit the model. ' +
  'The full text stays in the session log.'

export interface SessionNotes {
  /** Hooks that record compactions of `session` in its note in the brain. */
  hooksFor(session: SessionRecord): MemoryHooks
}

/**
 * The session note in the brain: made on a session's first compaction, then each compaction
 * adds a line to its log. Nothing here can stop a turn (the caller ignores failures), and a
 * read-only or missing brain just means nothing is written.
 */
export function createSessionNotes(access: BrainAccess): SessionNotes {
  const paths = new Map<string, string>()

  async function ensureNote(session: SessionRecord): Promise<string | undefined> {
    const known = paths.get(session.id)
    if (known !== undefined) return known
    const written = await writeSessionNote({
      brain: access.brain,
      writer: access.writer,
      session: {
        id: session.id,
        title: session.title,
        project: session.projectId,
        startedAt: session.createdAt,
        turns: session.turnIds.length,
        summary: NOTE_SUMMARY,
      },
    })
    if (!written.ok) return undefined
    paths.set(session.id, written.path)
    return written.path
  }

  async function log(session: SessionRecord, entry: string): Promise<void> {
    const path = await ensureNote(session)
    if (path === undefined) return
    await access.writer.appendLog(path, entry.slice(0, MAX_ENTRY_CHARS), LOG_HEADING)
  }

  return {
    hooksFor: (session) => ({
      flush: (batch: FlushBatch) =>
        log(
          session,
          `Turns ${String(batch.from)}-${String(batch.to)} are being summarized; the full text stays in session ${batch.sessionId}.`,
        ),
      archived: (record: ArchiveRecord) =>
        log(
          session,
          `Turns ${String(record.from)}-${String(record.to)} of session ${record.sessionId} were summarized for the model; the full text is in the session log.`,
        ),
    }),
  }
}
