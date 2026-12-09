import { posix, win32 } from 'node:path'
import type { Env, OsInfo } from './types.js'

const APP_DIR = 'SIRUS'

const present = (value: string | undefined): string | undefined =>
  value === undefined || value === '' ? undefined : value

/**
 * Where SIRUS keeps its data. `SIRUS_HOME` overrides everything; otherwise macOS uses
 * Application Support, Windows `%APPDATA%`, and everything else the XDG data folder.
 */
export function resolveAppDataDir(os: OsInfo, env: Env): string {
  const flavour = os.platform === 'win32' ? win32 : posix
  const override = present(env.SIRUS_HOME)
  if (override !== undefined) return override
  if (os.platform === 'darwin') {
    return flavour.join(os.homeDir, 'Library', 'Application Support', APP_DIR)
  }
  if (os.platform === 'win32') {
    const appData = present(env.APPDATA) ?? flavour.join(os.homeDir, 'AppData', 'Roaming')
    return flavour.join(appData, APP_DIR)
  }
  const xdg = present(env.XDG_DATA_HOME)
  const dataHome =
    xdg !== undefined && flavour.isAbsolute(xdg) ? xdg : flavour.join(os.homeDir, '.local', 'share')
  return flavour.join(dataHome, APP_DIR.toLowerCase())
}
