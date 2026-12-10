import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { isAbsolute, join, relative } from 'node:path'
import { z } from 'zod'
import { nodeExec, type ExecFn } from '@sirus/web'
import { RUN_PROFILE_PREFIX, browserRoot, pidFilePath } from './paths.js'

/** What SIRUS needs from the operating system's process list. Tests pass a fake. */
export interface ProcessTable {
  /** The command line of a running process, or undefined when there is none. */
  commandOf(pid: number): Promise<string | undefined>
  kill(pid: number, signal: NodeJS.Signals): void
}

const PidFileSchema = z.strictObject({
  pid: z.number().int().positive(),
  executable: z.string().min(1),
  /** The SIRUS process that started it. While that one lives, its browser is not a leftover. */
  owner: z.number().int().positive(),
})

/** The real process list: `ps` on macOS and Linux. Windows has none here, so nothing is killed. */
export function systemProcessTable(
  platform: NodeJS.Platform,
  exec: ExecFn = nodeExec,
): ProcessTable {
  return {
    async commandOf(pid) {
      if (platform === 'win32') return undefined
      try {
        const out = await exec('ps', ['-o', 'args=', '-p', String(pid)], { timeoutMs: 5_000 })
        const line = out.stdout.trim()
        return out.code === 0 && line !== '' ? line : undefined
      } catch {
        return undefined
      }
    },
    kill(pid, signal) {
      process.kill(pid, signal)
    },
  }
}

/** Note the running browser, so a crash of SIRUS itself can be cleaned up next time. */
export async function writePidFile(
  dataDir: string,
  pid: number,
  executable: string,
  owner: number = process.pid,
): Promise<void> {
  await mkdir(browserRoot(dataDir), { recursive: true })
  await writeFile(pidFilePath(dataDir), JSON.stringify({ pid, executable, owner }), {
    mode: 0o600,
  })
}

export async function removePidFile(dataDir: string): Promise<void> {
  await rm(pidFilePath(dataDir), { force: true })
}

async function readPidFile(dataDir: string): Promise<z.infer<typeof PidFileSchema> | undefined> {
  try {
    const parsed = PidFileSchema.safeParse(JSON.parse(await readFile(pidFilePath(dataDir), 'utf8')))
    return parsed.success ? parsed.data : undefined
  } catch {
    return undefined
  }
}

const inside = (root: string, path: string): boolean => {
  const rel = relative(root, path)
  return rel !== '' && !rel.startsWith('..') && !isAbsolute(rel)
}

/** True when `command` runs exactly `executable` (alone or followed by its arguments). */
const runs = (command: string, executable: string): boolean =>
  command === executable || command.startsWith(`${executable} `)

async function removeRunProfiles(dataDir: string): Promise<void> {
  const entries = await readdir(browserRoot(dataDir), { withFileTypes: true }).catch(() => [])
  const doomed = entries.filter((e) => e.isDirectory() && e.name.startsWith(RUN_PROFILE_PREFIX))
  await Promise.all(
    doomed.map((e) => rm(join(browserRoot(dataDir), e.name), { recursive: true, force: true })),
  )
}

/**
 * After a crash, a browser SIRUS started may still be running. Kill it, but only when the pid
 * file names a program inside SIRUS's browser folder AND the process with that pid is running
 * exactly that program: a pid the system has since given to something else is left alone, and
 * nothing is ever killed by name. A browser whose SIRUS process still runs is not a leftover.
 * Old throwaway profiles are deleted. True when one was killed.
 */
export async function cleanupLeftover(dataDir: string, table: ProcessTable): Promise<boolean> {
  const noted = await readPidFile(dataDir)
  // Another SIRUS process (or this one) is still running its browser: nothing is left over.
  if (noted !== undefined && (await table.commandOf(noted.owner)) !== undefined) return false
  let killed = false
  if (noted !== undefined && inside(browserRoot(dataDir), noted.executable)) {
    const command = await table.commandOf(noted.pid)
    if (command !== undefined && runs(command, noted.executable)) {
      try {
        table.kill(noted.pid, 'SIGKILL')
        killed = true
      } catch {
        killed = false
      }
    }
  }
  await removePidFile(dataDir)
  await removeRunProfiles(dataDir)
  return killed
}
