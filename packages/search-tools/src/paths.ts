import { join } from 'node:path'

/** Where SIRUS keeps its local search tools: `<dataDir>/tools`. */
export const toolsRoot = (dataDir: string): string => join(dataDir, 'tools')

export const uvRoot = (dataDir: string): string => join(toolsRoot(dataDir), 'uv')

/** One downloaded uv version: `<dataDir>/tools/uv/<version>`. */
export const uvVersionDir = (dataDir: string, version: string): string =>
  join(uvRoot(dataDir), version)

/** Written last, so its presence means a finished install. */
export const installRecordPath = (dataDir: string): string => join(uvRoot(dataDir), 'install.json')

/** uv's package cache and its managed Pythons live here, never in the user's own folders. */
export const cacheDir = (dataDir: string): string => join(toolsRoot(dataDir), 'cache')
export const pythonDir = (dataDir: string): string => join(toolsRoot(dataDir), 'python')
