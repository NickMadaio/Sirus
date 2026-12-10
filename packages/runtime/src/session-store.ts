import { randomUUID } from 'node:crypto'
import { appendFile, mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import {
  ChatMessageSchema,
  IdSchema,
  IsoTimestampSchema,
  PermissionModeSchema,
  SirusError,
  TurnEventSchema,
  parseContract,
  toIsoTimestamp,
  type ChatMessage,
  type Clock,
  type IdGen,
  type PermissionMode,
  type TurnEvent,
} from '@sirus/contracts'

/** Chats that name no project go to General (see `project-store.ts`). */
export const DEFAULT_PROJECT = 'general'

const SAFE_ID = /^[A-Za-z0-9][A-Za-z0-9_.-]*$/

/** The size of the last prompt the runtime counted, and how many history messages it held. */
export const LastPromptSchema = z.strictObject({
  tokens: z.number().int().positive(),
  messageCount: z.number().int().nonnegative(),
})

export const SessionRecordSchema = z.strictObject({
  id: IdSchema.regex(SAFE_ID, 'letters, digits, _ . - only, starting with a letter or digit'),
  title: z.string().min(1).max(200),
  projectId: IdSchema,
  /** This chat's permission mode; absent means the default from settings. */
  mode: PermissionModeSchema.optional(),
  createdAt: IsoTimestampSchema,
  updatedAt: IsoTimestampSchema,
  /** What the next turn starts from: earlier questions, tool calls and answers, trimmed to fit. */
  history: z.array(ChatMessageSchema),
  /** The turns of this session, oldest first. */
  turnIds: z.array(IdSchema),
  /** Calibrates the token estimate for the next turn; present only while `history` extends it. */
  lastPrompt: LastPromptSchema.optional(),
  /** The secret that marks this session's breadcrumbs; made at the first compaction. */
  crumbNonce: z
    .string()
    .regex(/^[\w-]{4,128}$/)
    .optional(),
})

export type SessionRecord = z.infer<typeof SessionRecordSchema>
export type LastPrompt = z.infer<typeof LastPromptSchema>

export interface CommitExtras {
  readonly lastPrompt?: LastPrompt | undefined
  /** Kept once set: a session's breadcrumbs are only valid with the nonce they were made with. */
  readonly crumbNonce?: string | undefined
}

export interface SessionPatch {
  readonly title?: string
  readonly projectId?: string
  readonly mode?: PermissionMode
}

export interface ProjectSummary {
  readonly id: string
  readonly name: string
  readonly sessionCount: number
}

export interface SessionWithEvents {
  readonly session: SessionRecord
  /** Every turn's events, in order. */
  readonly events: readonly TurnEvent[]
}

export interface SessionStore {
  create(input?: { readonly title?: string; readonly projectId?: string }): Promise<SessionRecord>
  /** Newest first, optionally one project's sessions. */
  list(projectId?: string): Promise<readonly SessionRecord[]>
  /** The session without its events; throws `validation` for an unknown id. */
  read(id: string): Promise<SessionRecord>
  get(id: string): Promise<SessionWithEvents>
  update(id: string, patch: SessionPatch): Promise<SessionRecord>
  /**
   * Move the session's files into `trash/sessions/<timestamp>-<id>/` beside the sessions folder,
   * so the owner can restore them by hand. Throws `validation` for an unknown id.
   */
  remove(id: string): Promise<SessionRecord>
  listProjects(): Promise<readonly ProjectSummary[]>
  /** Add events to the session's log (one JSON line each). */
  appendEvents(id: string, events: readonly TurnEvent[]): Promise<void>
  /**
   * A turn finished: remember its id and the history the next turn starts from, and, when the
   * history still starts with what the model last saw, how many tokens that was.
   */
  commitTurn(
    id: string,
    turnId: string,
    history: readonly ChatMessage[],
    extras?: CommitExtras,
  ): Promise<SessionRecord>
}

export interface SessionStoreOptions {
  /** `<dataDir>/sessions`. */
  readonly dir: string
  readonly clock: Clock
  readonly idGen: IdGen
  /** Where deleted sessions go (`dataDirs(...).trash`). */
  readonly trashDir: string
  /** File moves; replaceable so a test can make one fail. */
  readonly move?: (from: string, to: string) => Promise<void>
}

const eventsFile = (dir: string, id: string): string => join(dir, `${id}.events.jsonl`)
const recordFile = (dir: string, id: string): string => join(dir, `${id}.json`)

function checkId(id: string): void {
  if (!SAFE_ID.test(id) || id.length > 128) {
    throw new SirusError('validation', `"${id}" is not a session id.`)
  }
}

function isMissing(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT'
}

/** Write to a temp file in the same folder, then rename over the target. */
async function writeAtomic(path: string, text: string): Promise<void> {
  const temp = `${path}.${randomUUID()}.tmp`
  try {
    await writeFile(temp, text)
    await rename(temp, path)
  } catch (error) {
    await rm(temp, { force: true })
    throw error
  }
}

type Move = (from: string, to: string) => Promise<void>

/** Move a file; false when there was nothing to move. */
async function moveIfPresent(move: Move, from: string, to: string): Promise<boolean> {
  try {
    await move(from, to)
    return true
  } catch (error) {
    if (isMissing(error)) return false
    throw error
  }
}

async function readEvents(path: string): Promise<readonly TurnEvent[]> {
  const text = await readFile(path, 'utf8').catch((error: unknown) => {
    if (isMissing(error)) return ''
    throw error
  })
  return text
    .split('\n')
    .filter((line) => line.trim() !== '')
    .flatMap((line) => {
      try {
        const parsed = TurnEventSchema.safeParse(JSON.parse(line))
        return parsed.success ? [parsed.data] : []
      } catch {
        return []
      }
    })
}

/** Sessions on disk: `<id>.json` (atomic writes) and `<id>.events.jsonl` (appended). */
export function createSessionStore(options: SessionStoreOptions): SessionStore {
  const { dir, clock, idGen, trashDir } = options
  const move: Move = options.move ?? rename
  let queue: Promise<unknown> = Promise.resolve()
  /** Changes to one store run one at a time, so a read-modify-write never loses an update. */
  const serial = <T>(work: () => Promise<T>): Promise<T> => {
    const next = queue.then(work, work)
    queue = next.catch(() => undefined)
    return next
  }
  const now = (): string => toIsoTimestamp(clock.now())

  async function read(id: string): Promise<SessionRecord> {
    checkId(id)
    try {
      const raw: unknown = JSON.parse(await readFile(recordFile(dir, id), 'utf8'))
      return parseContract(SessionRecordSchema, raw, `session ${id}`)
    } catch (error) {
      if (isMissing(error)) throw new SirusError('validation', `No session "${id}".`)
      throw error
    }
  }

  async function save(record: SessionRecord): Promise<SessionRecord> {
    await mkdir(dir, { recursive: true })
    await writeAtomic(recordFile(dir, record.id), `${JSON.stringify(record, null, 2)}\n`)
    return record
  }

  async function list(projectId?: string): Promise<readonly SessionRecord[]> {
    const names = await readdir(dir).catch(() => [] as string[])
    const ids = names.filter((n) => n.endsWith('.json')).map((n) => n.slice(0, -'.json'.length))
    const records = await Promise.all(ids.map((id) => read(id).catch(() => undefined)))
    return records
      .filter((r): r is SessionRecord => r !== undefined)
      .filter((r) => projectId === undefined || r.projectId === projectId)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || b.id.localeCompare(a.id))
  }

  return {
    read,
    list,
    create: (input = {}) =>
      serial(async () => {
        const stamp = now()
        const projectId = input.projectId ?? DEFAULT_PROJECT
        const record: SessionRecord = {
          id: idGen.next('sess'),
          title: input.title ?? 'New chat',
          projectId,
          createdAt: stamp,
          updatedAt: stamp,
          history: [],
          turnIds: [],
        }
        return save(parseContract(SessionRecordSchema, record, 'new session'))
      }),
    async get(id) {
      const session = await read(id)
      return { session, events: await readEvents(eventsFile(dir, id)) }
    },
    update: (id, patch) =>
      serial(async () => {
        const current = await read(id)
        const next = {
          ...current,
          ...(patch.title === undefined ? {} : { title: patch.title }),
          ...(patch.projectId === undefined ? {} : { projectId: patch.projectId }),
          ...(patch.mode === undefined ? {} : { mode: patch.mode }),
          updatedAt: now(),
        }
        return save(parseContract(SessionRecordSchema, next, 'session update'))
      }),
    remove: (id) =>
      serial(async () => {
        const record = await read(id)
        const stamp = new Date(clock.now()).toISOString().replace(/[:.]/g, '-')
        const target = join(trashDir, `${stamp}-${id}`)
        await mkdir(target, { recursive: true })
        // Record first, then events; if the events fail to move, put the record back so the
        // session is whole in one place, never split between the two.
        const trashed = join(target, `${id}.json`)
        await move(recordFile(dir, id), trashed)
        try {
          await moveIfPresent(move, eventsFile(dir, id), join(target, `${id}.events.jsonl`))
        } catch (error) {
          await move(trashed, recordFile(dir, id))
          throw error
        }
        return record
      }),
    async listProjects() {
      const counts = new Map<string, number>([[DEFAULT_PROJECT, 0]])
      for (const record of await list()) {
        counts.set(record.projectId, (counts.get(record.projectId) ?? 0) + 1)
      }
      return [...counts].map(([id, sessionCount]) => ({ id, name: id, sessionCount }))
    },
    appendEvents: (id, events) =>
      serial(async () => {
        checkId(id)
        if (events.length === 0) return
        await mkdir(dir, { recursive: true })
        await appendFile(
          eventsFile(dir, id),
          `${events.map((event) => JSON.stringify(event)).join('\n')}\n`,
        )
      }),
    commitTurn: (id, turnId, history, extras) =>
      serial(async () => {
        const current = await read(id)
        const next = {
          ...current,
          // The count belongs to this history only: a commit without one clears it.
          lastPrompt: extras?.lastPrompt,
          crumbNonce: current.crumbNonce ?? extras?.crumbNonce,
          history: [...history],
          turnIds: current.turnIds.includes(turnId)
            ? current.turnIds
            : [...current.turnIds, turnId],
          updatedAt: now(),
        }
        return save(parseContract(SessionRecordSchema, next, 'session commit'))
      }),
  }
}
