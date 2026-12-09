import { createHash, randomBytes } from 'node:crypto'
import { constants as fsConstants, promises as fsp } from 'node:fs'
import path from 'node:path'

/** Pause for `ms` milliseconds. */
export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export function normalizeEol(text: string): string {
  return text.replaceAll('\r\n', '\n')
}

/** The content hash used for conflict checks: SHA-256 of the text with CRLF turned into LF. */
export function contentHash(text: string): string {
  return createHash('sha256').update(normalizeEol(text)).digest('hex')
}

export function errorCode(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null || !('code' in error)) return undefined
  const { code } = error
  return typeof code === 'string' ? code : undefined
}

/** Read a UTF-8 file, or `null` when it does not exist. */
export async function readTextIfExists(file: string): Promise<string | null> {
  try {
    return await fsp.readFile(file, 'utf8')
  } catch (error) {
    if (errorCode(error) === 'ENOENT') return null
    throw error
  }
}

const RETRYABLE_RENAME = new Set(['EPERM', 'EBUSY', 'EACCES'])
const RENAME_ATTEMPTS = 6

async function renameWithRetry(from: string, to: string): Promise<void> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      await fsp.rename(from, to)
      return
    } catch (error) {
      const code = errorCode(error)
      const retry = code !== undefined && RETRYABLE_RENAME.has(code)
      if (!retry || attempt >= RENAME_ATTEMPTS) throw error
      // Obsidian or antivirus can hold a file briefly on Windows; back off and try again.
      await sleep(10 * 2 ** attempt)
    }
  }
}

export interface AtomicWriteOptions {
  /**
   * Create only: fail with `EEXIST` (and leave the existing file alone) when something already
   * sits at the target, even if it appeared a moment ago. Used for new notes.
   */
  readonly exclusive?: boolean
}

/** Errors that mean "this file system cannot hard-link", so create-only falls back to `wx`. */
const NO_HARD_LINKS = new Set(['EPERM', 'ENOTSUP', 'EOPNOTSUPP', 'ENOSYS', 'EXDEV'])

async function modeOf(file: string): Promise<number | undefined> {
  try {
    return (await fsp.stat(file)).mode & 0o7777
  } catch {
    return undefined
  }
}

/** Flush a directory's entries to disk where the platform allows it (not Windows). */
async function syncDir(dir: string): Promise<void> {
  let handle: Awaited<ReturnType<typeof fsp.open>> | undefined
  try {
    handle = await fsp.open(dir, 'r')
    await handle.sync()
  } catch {
    // Directories cannot be opened or synced on every platform; the file itself is already synced.
  } finally {
    await handle?.close().catch(() => undefined)
  }
}

async function putInPlace(tmp: string, file: string, exclusive: boolean): Promise<void> {
  if (!exclusive) {
    await renameWithRetry(tmp, file)
    return
  }
  try {
    // `link` fails with EEXIST instead of replacing, unlike `rename`.
    await fsp.link(tmp, file)
  } catch (error) {
    const code = errorCode(error)
    if (code === undefined || !NO_HARD_LINKS.has(code)) throw error
    await fsp.copyFile(tmp, file, fsConstants.COPYFILE_EXCL)
  }
  await fsp.rm(tmp, { force: true })
}

/**
 * Write a temp file next to the target (synced to disk, with the target's current mode when it
 * has one), then put it in place: renamed over the target, or linked in only if nothing is
 * there (`exclusive`). The directory is synced afterwards so the new name survives a crash.
 */
export async function atomicWriteFile(
  file: string,
  content: string,
  options: AtomicWriteOptions = {},
): Promise<void> {
  const dir = path.dirname(file)
  await fsp.mkdir(dir, { recursive: true })
  const tmp = path.join(dir, `.${path.basename(file)}.${randomBytes(6).toString('hex')}.tmp`)
  const mode = await modeOf(file)
  try {
    const handle = await fsp.open(tmp, 'wx', mode ?? 0o666)
    try {
      await handle.writeFile(content, 'utf8')
      if (mode !== undefined) await handle.chmod(mode)
      await handle.sync()
    } finally {
      await handle.close()
    }
    await putInPlace(tmp, file, options.exclusive === true)
  } catch (error) {
    await fsp.rm(tmp, { force: true })
    throw error
  }
  await syncDir(dir)
}
