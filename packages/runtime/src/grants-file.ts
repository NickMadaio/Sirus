import { randomBytes } from 'node:crypto'
import { mkdir, open, readFile, rename, rm } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import type { GrantPersistence } from '@sirus/computer'

export const GRANTS_FILE = 'computer-grants.json'

const isMissing = (error: unknown): boolean =>
  typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT'

/** Flush the folder's entries where the platform allows it, so the new name survives a crash. */
async function syncDir(dir: string): Promise<void> {
  const handle = await open(dir, 'r').catch(() => undefined)
  try {
    await handle?.sync()
  } catch {
    // Some platforms cannot sync a folder; the file itself is already on disk.
  } finally {
    await handle?.close().catch(() => undefined)
  }
}

/** Temp file next to the target (private, synced), then renamed over it. */
export async function writeFileAtomic(path: string, text: string): Promise<void> {
  const dir = dirname(path)
  await mkdir(dir, { recursive: true })
  const temp = join(dir, `.${basename(path)}.${randomBytes(6).toString('hex')}.tmp`)
  try {
    const handle = await open(temp, 'wx', 0o600)
    try {
      await handle.writeFile(text, 'utf8')
      await handle.sync()
    } finally {
      await handle.close()
    }
    await rename(temp, path)
  } catch (error) {
    await rm(temp, { force: true }).catch(() => undefined)
    throw error
  }
  await syncDir(dir)
}

/**
 * Where lasting app grants live: a private JSON file. A missing file means no grants; a file
 * that cannot be read or parsed is reported to the grant store, which then starts with none.
 */
export function createGrantsFile(path: string): GrantPersistence {
  return {
    async read() {
      try {
        return JSON.parse(await readFile(path, 'utf8')) as unknown
      } catch (error) {
        if (isMissing(error)) return undefined
        throw error
      }
    },
    write: (data) => writeFileAtomic(path, `${JSON.stringify(data, null, 2)}\n`),
  }
}

/**
 * Keep an unreadable grants file instead of letting the next save overwrite it: it moves to
 * `computer-grants.corrupt-<time>.json` beside it. Returns the new path, or undefined if it
 * could not be moved.
 */
export async function moveAsideCorrupt(path: string, nowMs: number): Promise<string | undefined> {
  const target = join(dirname(path), `computer-grants.corrupt-${String(nowMs)}.json`)
  try {
    await rename(path, target)
    return target
  } catch {
    return undefined
  }
}
