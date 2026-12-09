import { homedir } from 'node:os'
import { openCommand, createClipboard } from './clipboard.js'
import { resolveAppDataDir } from './data-dir.js'
import { nodeExec } from './exec.js'
import type { Platform, PlatformOptions } from './types.js'

/** OS integration behind one interface. Inject `exec`, `os` and `env` in tests. */
export function createPlatform(options: PlatformOptions = {}): Platform {
  const os = options.os ?? { platform: process.platform, homeDir: homedir() }
  const env = options.env ?? process.env
  const exec = options.exec ?? nodeExec
  return {
    os,
    env,
    exec,
    appDataDir: () => resolveAppDataDir(os, env),
    clipboard: createClipboard(os, env, exec),
    async openPath(path) {
      const { command, args } = openCommand(os, path)
      await exec(command, args)
    },
  }
}
