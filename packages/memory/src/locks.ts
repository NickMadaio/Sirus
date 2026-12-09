import { createHash, randomBytes } from 'node:crypto'
import { promises as fsp } from 'node:fs'
import path from 'node:path'
import { z } from 'zod'
import type { Clock } from '@sirus/contracts'
import { errorCode, readTextIfExists, sleep } from './fs-util.js'

export const LOCK_TTL_MS = 10_000
const LOCK_WAIT_MS = 15_000

const LockRecordSchema = z.object({
  host: z.string(),
  pid: z.number(),
  createdAt: z.number(),
  ttlMs: z.number(),
  token: z.string(),
})

type LockRecord = z.infer<typeof LockRecordSchema>

export interface LockOptions {
  readonly locksDir: string
  /** The note's brain-relative path. */
  readonly note: string
  readonly host: string
  readonly pid: number
  readonly clock: Clock
  readonly ttlMs?: number
  readonly waitMs?: number
}

export interface Lock {
  release(): Promise<void>
}

/** A file-name-safe lock name for a note path. */
export function lockFileName(note: string): string {
  const encoded = encodeURIComponent(note.replaceAll('\\', '/'))
  return encoded.length <= 120
    ? `${encoded}.lock`
    : `${createHash('sha256').update(note).digest('hex')}.lock`
}

function parseRecord(text: string): LockRecord | null {
  try {
    const parsed = LockRecordSchema.safeParse(JSON.parse(text))
    return parsed.success ? parsed.data : null
  } catch {
    return null
  }
}

/** Stale: from another host, past its lifetime, or unreadable and old. */
export function isStale(
  record: LockRecord | null,
  host: string,
  now: number,
  ageMs: number,
): boolean {
  if (record === null) return ageMs > LOCK_TTL_MS
  return record.host !== host || now - record.createdAt > record.ttlMs
}

async function tryCreate(file: string, record: LockRecord): Promise<boolean> {
  try {
    await fsp.writeFile(file, JSON.stringify(record), { flag: 'wx' })
    return true
  } catch (error) {
    if (errorCode(error) === 'EEXIST') return false
    throw error
  }
}

async function clearIfStale(file: string, options: LockOptions): Promise<void> {
  const text = await readTextIfExists(file)
  if (text === null) return
  const stat = await fsp.stat(file).catch(() => null)
  const age = stat === null ? 0 : options.clock.now() - stat.mtimeMs
  if (!isStale(parseRecord(text), options.host, options.clock.now(), age)) return
  // Only remove the lock we judged stale, not a fresh one that replaced it meanwhile.
  if ((await readTextIfExists(file)) === text) await fsp.rm(file, { force: true })
}

/**
 * Take a soft lock on a note. Locks only reduce collisions; the hash check is the real safety.
 * Returns `null` when the lock could not be had within the wait.
 */
export async function acquireLock(options: LockOptions): Promise<Lock | null> {
  const file = path.join(options.locksDir, lockFileName(options.note))
  await fsp.mkdir(options.locksDir, { recursive: true })
  const ttlMs = options.ttlMs ?? LOCK_TTL_MS
  const deadline = options.clock.now() + (options.waitMs ?? LOCK_WAIT_MS)
  const token = randomBytes(8).toString('hex')
  for (;;) {
    const record = {
      host: options.host,
      pid: options.pid,
      createdAt: options.clock.now(),
      ttlMs,
      token,
    }
    if (await tryCreate(file, record)) return { release: () => releaseLock(file, token) }
    await clearIfStale(file, options)
    if (options.clock.now() >= deadline) return null
    await sleep(1 + Math.floor(Math.random() * 6))
  }
}

async function releaseLock(file: string, token: string): Promise<void> {
  const text = await readTextIfExists(file)
  if (text !== null && parseRecord(text)?.token === token) await fsp.rm(file, { force: true })
}
