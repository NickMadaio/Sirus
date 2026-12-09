import { cp, mkdir, rename, rm } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { errnoCode } from './context.js'

/** The folder for one batch of deletions: `<appData>/trash/<timestamp>`. */
export function trashBatchDir(appData: string, nowMs: number): string {
  const stamp = new Date(nowMs).toISOString().replace(/[:.]/g, '-')
  return join(appData, 'trash', stamp)
}

export function trashTarget(batchDir: string, index: number, path: string): string {
  return join(batchDir, `${index}-${basename(path)}`)
}

/**
 * Move a file or folder into the trash. A rename when possible; across drives, a copy followed
 * by removing the original (the copy is already in the trash by then).
 */
export async function moveToTrash(from: string, to: string): Promise<void> {
  await mkdir(join(to, '..'), { recursive: true })
  try {
    await rename(from, to)
  } catch (error) {
    if (errnoCode(error) !== 'EXDEV') throw error
    await cp(from, to, { recursive: true })
    await rm(from, { recursive: true })
  }
}
