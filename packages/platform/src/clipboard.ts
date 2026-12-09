import { SirusError } from '@sirus/contracts'
import type { Clipboard, Env, ExecFn, ExecResult, OsInfo } from './types.js'

const CLIPBOARD_TIMEOUT_MS = 5_000

interface Command {
  readonly command: string
  readonly args: readonly string[]
}

interface Commands {
  readonly read: Command
  readonly write: Command
}

const WINDOWS: Commands = {
  read: {
    command: 'powershell',
    args: ['-NoProfile', '-NonInteractive', '-Command', 'Get-Clipboard -Raw'],
  },
  write: {
    command: 'powershell',
    args: [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      '[Console]::InputEncoding=[Text.Encoding]::UTF8; [Console]::In.ReadToEnd() | Set-Clipboard',
    ],
  },
}

const MAC: Commands = {
  read: { command: 'pbpaste', args: [] },
  write: { command: 'pbcopy', args: [] },
}

function linuxCommands(env: Env): Commands {
  if ((env.WAYLAND_DISPLAY ?? '') !== '') {
    return {
      read: { command: 'wl-paste', args: ['--no-newline'] },
      write: { command: 'wl-copy', args: [] },
    }
  }
  return {
    read: { command: 'xclip', args: ['-selection', 'clipboard', '-o'] },
    write: { command: 'xclip', args: ['-selection', 'clipboard'] },
  }
}

function commandsFor(os: OsInfo, env: Env): Commands {
  if (os.platform === 'darwin') return MAC
  if (os.platform === 'win32') return WINDOWS
  return linuxCommands(env)
}

function requireSuccess(result: ExecResult, command: string): ExecResult {
  if (result.code === 0) return result
  const detail = result.stderr.trim()
  throw new SirusError(
    'tool_failed',
    `${command} exited with code ${String(result.code)}${detail === '' ? '' : `: ${detail}`}`,
  )
}

/** The system clipboard through the OS's own command-line tools. */
export function createClipboard(os: OsInfo, env: Env, exec: ExecFn): Clipboard {
  const commands = commandsFor(os, env)
  return {
    async read() {
      const { command, args } = commands.read
      const result = await exec(command, args, { timeoutMs: CLIPBOARD_TIMEOUT_MS })
      return requireSuccess(result, command).stdout
    },
    async write(text) {
      const { command, args } = commands.write
      const result = await exec(command, args, { input: text, timeoutMs: CLIPBOARD_TIMEOUT_MS })
      requireSuccess(result, command)
    },
  }
}

/** The command that opens a path with its default app. */
export function openCommand(os: OsInfo, path: string): Command {
  if (os.platform === 'darwin') return { command: 'open', args: [path] }
  if (os.platform === 'win32') return { command: 'cmd', args: ['/c', 'start', '""', path] }
  return { command: 'xdg-open', args: [path] }
}
