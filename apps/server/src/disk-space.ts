import { statfs } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'

type Stat = (dir: string) => Promise<{ readonly bavail: bigint; readonly bsize: bigint }>

/** Where downloaded models land, most specific first, ending at the home folder. */
export function modelDirCandidates(
  env: Readonly<Record<string, string | undefined>>,
  home: string,
): readonly string[] {
  const chosen = env.OLLAMA_MODELS?.trim()
  return [
    ...(chosen === undefined || chosen === '' ? [] : [chosen]),
    join(home, '.ollama', 'models'),
    join(home, '.ollama'),
    home,
  ]
}

/** Free bytes on the disk holding the first folder that can be read; undefined if none can. */
export async function freeDiskBytesFor(
  dirs: readonly string[],
  stat: Stat,
): Promise<number | undefined> {
  for (const dir of dirs) {
    try {
      const found = await stat(dir)
      return Number(found.bavail * found.bsize)
    } catch {
      // try the next folder
    }
  }
  return undefined
}

/** Free bytes where a download will land (the runtime's models folder, else the home disk). */
export function freeModelDiskBytes(
  env: Readonly<Record<string, string | undefined>> = process.env,
): Promise<number | undefined> {
  return freeDiskBytesFor(modelDirCandidates(env, homedir()), (dir) =>
    statfs(dir, { bigint: true }),
  )
}
