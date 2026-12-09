import { posix, win32 } from 'node:path'
import { resolveSirusHome, type PathEnv } from '@sirus/runtime'

export type { PathEnv }

export interface DataDirs {
  /** SIRUS's data directory. */
  readonly home: string
  /** One JSON file per probed model. */
  readonly profiles: string
  /** One JSONL file per turn, in a folder per day. */
  readonly traces: string
}

type Join = (...parts: string[]) => string

/** Where SIRUS keeps its data on this platform. `SIRUS_HOME` overrides the whole location. */
export function resolveDataDirs(env: PathEnv): DataDirs {
  const home = resolveSirusHome(env)
  const join: Join = (...parts) => (env.platform === 'win32' ? win32 : posix).join(...parts)
  return { home, profiles: join(home, 'profiles'), traces: join(home, 'traces') }
}
