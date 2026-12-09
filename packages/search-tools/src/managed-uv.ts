import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { cacheDir, pythonDir, uvVersionDir } from './paths.js'
import { readInstallRecordSync } from './record.js'

/** A uv SIRUS can run, with its cache and Pythons kept in the data folder. */
export interface ManagedUv {
  readonly command: string
  readonly env: Readonly<Record<string, string>>
}

/** The downloaded uv, or undefined when it is not installed. Read each time, so an install shows at once. */
export function resolveManagedUv(dataDir: string): ManagedUv | undefined {
  const record = readInstallRecordSync(dataDir)
  if (record === undefined) return undefined
  const command = join(uvVersionDir(dataDir, record.version), record.executable)
  if (!existsSync(command)) return undefined
  return {
    command,
    env: {
      UV_CACHE_DIR: cacheDir(dataDir),
      UV_PYTHON_INSTALL_DIR: pythonDir(dataDir),
      // The user's own uv settings must not change what a pinned tool run does.
      UV_NO_CONFIG: '1',
    },
  }
}
