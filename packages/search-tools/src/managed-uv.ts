import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DDGS_REQUIREMENTS } from './ddgs-requirements.js'
import { cacheDir, pythonDir, toolsRoot, uvVersionDir } from './paths.js'
import { readInstallRecordSync } from './record.js'

/** A uv SIRUS can run, with its cache and Pythons kept in the data folder. */
export interface ManagedUv {
  readonly command: string
  /** The whole environment for the run: an allow-list, never the parent's full environment. */
  readonly env: Readonly<Record<string, string>>
  /** Where to run: SIRUS's own tools folder, not the user's. */
  readonly cwd: string
  /** The hash-pinned requirements file for ddgs, written into the tools folder. */
  readonly requirementsFile: string
}

/** The only variables of the parent's environment a search tool run may see. */
const ALLOWED_ENV = [
  'PATH',
  'HOME',
  'TMPDIR',
  'LANG',
  'HTTP_PROXY',
  'HTTPS_PROXY',
  'NO_PROXY',
  'http_proxy',
  'https_proxy',
  'no_proxy',
  // Windows needs these for sockets and temp files.
  'SystemRoot',
  'TEMP',
  'TMP',
  'USERPROFILE',
] as const

export type HostEnv = Readonly<Record<string, string | undefined>>

/** Copy just the allow-listed variables that are set. */
export function allowListedEnv(host: HostEnv): Readonly<Record<string, string>> {
  const entries = ALLOWED_ENV.flatMap((name) => {
    const value = host[name]
    return value === undefined ? [] : [[name, value] as const]
  })
  return Object.fromEntries(entries)
}

function ensureRequirements(dataDir: string): string {
  const file = join(toolsRoot(dataDir), 'ddgs-requirements.txt')
  mkdirSync(toolsRoot(dataDir), { recursive: true })
  const current = existsSync(file) ? readFileSync(file, 'utf8') : undefined
  if (current !== DDGS_REQUIREMENTS) writeFileSync(file, DDGS_REQUIREMENTS, { mode: 0o644 })
  return file
}

/**
 * The downloaded uv, or undefined when it is not installed (there is no fallback to a uv on PATH:
 * installing is the user's consent). Read each time, so an install shows at once.
 */
export function resolveManagedUv(
  dataDir: string,
  host: HostEnv = process.env,
): ManagedUv | undefined {
  const record = readInstallRecordSync(dataDir)
  if (record === undefined) return undefined
  const command = join(uvVersionDir(dataDir, record.version), record.executable)
  if (!existsSync(command)) return undefined
  try {
    return {
      command,
      cwd: toolsRoot(dataDir),
      requirementsFile: ensureRequirements(dataDir),
      env: {
        ...allowListedEnv(host),
        UV_CACHE_DIR: cacheDir(dataDir),
        UV_PYTHON_INSTALL_DIR: pythonDir(dataDir),
        // The user's own uv settings must not change what a pinned tool run does.
        UV_NO_CONFIG: '1',
        UV_MANAGED_PYTHON: '1',
      },
    }
  } catch {
    return undefined
  }
}
