import { posix, win32 } from 'node:path'

export interface PathEnv {
  readonly vars: Readonly<Record<string, string | undefined>>
  readonly platform: NodeJS.Platform
  readonly homeDir: string
}

export interface DataDirs {
  /** SIRUS's data directory. */
  readonly home: string
  /** One JSON file per probed model. */
  readonly profiles: string
  /** One JSONL file per turn, in a folder per day. */
  readonly traces: string
}

const APP_DIR = 'SIRUS'

const present = (value: string | undefined): string | undefined =>
  value === undefined || value === '' ? undefined : value

type Join = (...parts: string[]) => string

function base(env: PathEnv): { readonly join: Join; readonly home: string } {
  const flavour = env.platform === 'win32' ? win32 : posix
  const join: Join = (...parts) => flavour.join(...parts)
  const isAbsolute = (path: string): boolean => flavour.isAbsolute(path)
  const override = present(env.vars.SIRUS_HOME)
  if (override !== undefined) return { join, home: override }
  if (env.platform === 'darwin') {
    return { join, home: join(env.homeDir, 'Library', 'Application Support', APP_DIR) }
  }
  if (env.platform === 'win32') {
    const appData = present(env.vars.APPDATA) ?? join(env.homeDir, 'AppData', 'Roaming')
    return { join, home: join(appData, APP_DIR) }
  }
  const xdg = present(env.vars.XDG_DATA_HOME)
  const dataHome = xdg !== undefined && isAbsolute(xdg) ? xdg : join(env.homeDir, '.local', 'share')
  return { join, home: join(dataHome, APP_DIR.toLowerCase()) }
}

/** Where SIRUS keeps its data on this platform. `SIRUS_HOME` overrides the whole location. */
export function resolveDataDirs(env: PathEnv): DataDirs {
  const { join, home } = base(env)
  return { home, profiles: join(home, 'profiles'), traces: join(home, 'traces') }
}
