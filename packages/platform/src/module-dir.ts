import { isSea } from 'node:sea'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

export interface ModuleDirEnv {
  /** Running as a Node single executable application. */
  readonly sea: boolean
  readonly execPath: string
}

const realEnv = (): ModuleDirEnv => ({ sea: isSea(), execPath: process.execPath })

/**
 * The folder this code lives in. Pass `import.meta.url`. Inside a single executable app the
 * bundle has no file of its own (`import.meta.url` is meaningless there), so the folder of
 * the executable stands in for it.
 */
export function moduleDirOf(importMetaUrl: string, env: ModuleDirEnv = realEnv()): string {
  return env.sea ? dirname(env.execPath) : dirname(fileURLToPath(importMetaUrl))
}
