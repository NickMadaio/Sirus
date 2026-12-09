import { readFileSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { z } from 'zod'
import { installRecordPath } from './paths.js'

/** What a finished install looks like on disk. */
export const InstallRecordSchema = z.strictObject({
  version: z.string().min(1),
  target: z.string().min(1),
  /** The program, relative to the version folder. */
  executable: z.string().min(1),
  archiveSha256: z.string().regex(/^[0-9a-f]{64}$/),
  installedAt: z.number().int().nonnegative(),
})
export type InstallRecord = z.infer<typeof InstallRecordSchema>

export function readInstallRecordSync(dataDir: string): InstallRecord | undefined {
  try {
    const raw: unknown = JSON.parse(readFileSync(installRecordPath(dataDir), 'utf8'))
    const parsed = InstallRecordSchema.safeParse(raw)
    return parsed.success ? parsed.data : undefined
  } catch {
    return undefined
  }
}

export async function writeInstallRecord(dataDir: string, record: InstallRecord): Promise<void> {
  const path = installRecordPath(dataDir)
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, `${JSON.stringify(record, null, 2)}\n`, { mode: 0o600 })
}
