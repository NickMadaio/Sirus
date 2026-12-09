import { createHash } from 'node:crypto'
import { promises as fsp } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createFixedClock } from '@sirus/contracts'
import { createBrain } from './create-brain.js'
import type { BrainHandle } from './brain-handle.js'

const made: string[] = []

/** A fresh temp directory, removed by `cleanupTemp`. Tests never touch a real home or notes folder. */
export async function tempDir(): Promise<string> {
  const dir = await fsp.realpath(await fsp.mkdtemp(path.join(os.tmpdir(), 'sirus-memory-')))
  made.push(dir)
  return dir
}

export async function cleanupTemp(): Promise<void> {
  await Promise.all(made.splice(0).map((dir) => fsp.rm(dir, { recursive: true, force: true })))
}

export const fixedClock = createFixedClock(Date.UTC(2026, 11, 9, 10, 0, 0), 1)

/** path -> sha256 of every file under `root` (directories are listed with an empty hash). */
export async function hashTree(
  root: string,
  dir = root,
): Promise<Readonly<Record<string, string>>> {
  const out: Record<string, string> = {}
  for (const entry of await fsp.readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    const rel = path.relative(root, full)
    if (entry.isDirectory()) Object.assign(out, { [rel]: '' }, await hashTree(root, full))
    else
      out[rel] = createHash('sha256')
        .update(await fsp.readFile(full))
        .digest('hex')
  }
  return out
}

export async function makeBrain(base: string, name = 'Brain'): Promise<BrainHandle> {
  const result = await createBrain(path.join(base, name), {
    locatorFile: path.join(base, 'home', 'locator.json'),
  })
  return result.brain
}
