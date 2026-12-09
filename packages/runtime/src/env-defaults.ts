import { posix, win32 } from 'node:path'

export const DEFAULT_OLLAMA_URL = 'http://127.0.0.1:11434'
const DEFAULT_OLLAMA_PORT = '11434'
const APP_DIR = 'SIRUS'

/** `OLLAMA_HOST` may be `host`, `host:port` or a full URL, and `0.0.0.0` means "this machine". */
export function normalizeOllamaHost(host: string): string {
  const hasScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(host)
  const url = new URL(hasScheme ? host : `http://${host}`)
  if (!hasScheme && url.port === '') url.port = DEFAULT_OLLAMA_PORT
  if (url.hostname === '0.0.0.0') url.hostname = '127.0.0.1'
  return url.toString().replace(/\/+$/, '')
}

/** The Ollama URL from `OLLAMA_HOST`, or the local default. */
export function ollamaUrlFromEnv(vars: Readonly<Record<string, string | undefined>>): string {
  const host = vars.OLLAMA_HOST
  return host === undefined || host === '' ? DEFAULT_OLLAMA_URL : normalizeOllamaHost(host)
}

export interface PathEnv {
  readonly vars: Readonly<Record<string, string | undefined>>
  readonly platform: NodeJS.Platform
  readonly homeDir: string
}

const present = (value: string | undefined): string | undefined =>
  value === undefined || value === '' ? undefined : value

/** Where SIRUS keeps its data on this platform. `SIRUS_HOME` overrides the whole location. */
export function resolveSirusHome(env: PathEnv): string {
  const flavour = env.platform === 'win32' ? win32 : posix
  const override = present(env.vars.SIRUS_HOME)
  if (override !== undefined) return override
  if (env.platform === 'darwin') {
    return flavour.join(env.homeDir, 'Library', 'Application Support', APP_DIR)
  }
  if (env.platform === 'win32') {
    const appData = present(env.vars.APPDATA) ?? flavour.join(env.homeDir, 'AppData', 'Roaming')
    return flavour.join(appData, APP_DIR)
  }
  const xdg = present(env.vars.XDG_DATA_HOME)
  const dataHome =
    xdg !== undefined && flavour.isAbsolute(xdg)
      ? xdg
      : flavour.join(env.homeDir, '.local', 'share')
  return flavour.join(dataHome, APP_DIR.toLowerCase())
}
