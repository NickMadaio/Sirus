import { createHash, randomBytes } from 'node:crypto'
import { promises as fsp } from 'node:fs'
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

/** Write a temp file next to the target, then rename it over the target. */
export async function atomicWriteFile(file: string, content: string): Promise<void> {
  await fsp.mkdir(path.dirname(file), { recursive: true })
  const tmp = path.join(
    path.dirname(file),
    `.${path.basename(file)}.${randomBytes(6).toString('hex')}.tmp`,
  )
  try {
    await fsp.writeFile(tmp, content, 'utf8')
    await renameWithRetry(tmp, file)
  } catch (error) {
    await fsp.rm(tmp, { force: true })
    throw error
  }
}
