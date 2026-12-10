import { readdir } from 'node:fs/promises'
import { join } from 'node:path'

const APP_ENDING = /\.app$/i
const DEFAULT_TTL_MS = 60_000

/** The folders macOS keeps apps in, and the user's own. */
export function appFolders(homeDir: string): readonly string[] {
  return [
    '/Applications',
    '/Applications/Utilities',
    '/System/Applications',
    '/System/Applications/Utilities',
    join(homeDir, 'Applications'),
  ]
}

export interface InstalledAppsOptions {
  readonly folders: readonly string[]
  readonly now: () => number
  /** Replaces the real folder read (tests). */
  readonly readDir?: (dir: string) => Promise<readonly string[]>
  readonly ttlMs?: number
}

export interface InstalledApps {
  /** The names of the apps on this machine, without ".app". Never throws. */
  names(): Promise<readonly string[]>
}

/** The names of installed apps, read from the app folders and remembered for a minute. */
export function createInstalledApps(options: InstalledAppsOptions): InstalledApps {
  const readDir = options.readDir ?? ((dir: string) => readdir(dir))
  const ttl = options.ttlMs ?? DEFAULT_TTL_MS
  let cached: { readonly at: number; readonly names: Promise<readonly string[]> } | undefined
  async function scan(): Promise<readonly string[]> {
    const lists = await Promise.all(
      options.folders.map((dir) => readDir(dir).catch((): readonly string[] => [])),
    )
    const names = lists.flat().filter((entry) => APP_ENDING.test(entry))
    return [...new Set(names.map((entry) => entry.replace(APP_ENDING, '')))]
  }
  return {
    async names() {
      const now = options.now()
      if (cached !== undefined && now - cached.at < ttl) return cached.names
      const names = scan()
      cached = { at: now, names }
      return names
    },
  }
}
