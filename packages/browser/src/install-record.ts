import { createHash } from 'node:crypto'
import { createReadStream, readFileSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { z } from 'zod'
import { installRecordPath, pinsPath } from './paths.js'

const Sha256 = z.string().regex(/^[0-9a-f]{64}$/)

/** What a finished install looks like on disk. */
export const InstallRecordSchema = z.strictObject({
  version: z.string().min(1),
  platform: z.string().min(1),
  /** The program, relative to the version folder. */
  executable: z.string().min(1),
  executableSha256: Sha256,
  archiveSha256: Sha256,
  archiveBytes: z.number().int().nonnegative(),
  installedAt: z.number().int().nonnegative(),
})

export type InstallRecord = z.infer<typeof InstallRecordSchema>

const PinsSchema = z.record(z.string(), Sha256)

/** The record of a finished install, or undefined when there is none or it is unreadable. */
export function readInstallRecordSync(dataDir: string): InstallRecord | undefined {
  try {
    const raw: unknown = JSON.parse(readFileSync(installRecordPath(dataDir), 'utf8'))
    const parsed = InstallRecordSchema.safeParse(raw)
    return parsed.success ? parsed.data : undefined
  } catch {
    return undefined
  }
}

async function writeJson(path: string, value: unknown): Promise<void> {
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 })
}

export const writeInstallRecord = (dataDir: string, record: InstallRecord): Promise<void> =>
  writeJson(installRecordPath(dataDir), record)

const pinKey = (version: string, platform: string): string => `${version}/${platform}`

async function readPins(dataDir: string): Promise<Readonly<Record<string, string>>> {
  try {
    const parsed = PinsSchema.safeParse(JSON.parse(await readFile(pinsPath(dataDir), 'utf8')))
    return parsed.success ? parsed.data : {}
  } catch {
    return {}
  }
}

export type PinCheck = { readonly ok: true } | { readonly ok: false; readonly expected: string }

/**
 * Trust on first use: Chrome for Testing publishes no checksums, so the first download of a
 * version records its SHA-256 and any later download of that version must match it.
 */
export async function checkPin(
  dataDir: string,
  version: string,
  platform: string,
  sha256: string,
): Promise<PinCheck> {
  const known = (await readPins(dataDir))[pinKey(version, platform)]
  return known === undefined || known === sha256 ? { ok: true } : { ok: false, expected: known }
}

export async function recordPin(
  dataDir: string,
  version: string,
  platform: string,
  sha256: string,
): Promise<void> {
  const pins = await readPins(dataDir)
  await writeJson(pinsPath(dataDir), { ...pins, [pinKey(version, platform)]: sha256 })
}

/** SHA-256 of a file, streamed. */
export function hashFile(path: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256')
    createReadStream(path)
      .on('data', (chunk) => hash.update(chunk))
      .on('error', reject)
      .on('end', () => {
        resolve(hash.digest('hex'))
      })
  })
}
