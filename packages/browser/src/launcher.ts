import { spawn, type ChildProcess } from 'node:child_process'
import type { Readable, Writable } from 'node:stream'
import { SirusError } from '@sirus/contracts'
import type { CdpTransport } from './cdp-client.js'
import { createPipeTransport } from './pipe-transport.js'

export interface LaunchedBrowser {
  readonly transport: CdpTransport
  /** The process id, when the process started. */
  readonly pid?: number | undefined
  /** Stop the process (it may already be gone): SIGTERM, then SIGKILL if it lingers. */
  kill(): void
}

export type Launcher = (executable: string, args: readonly string[]) => LaunchedBrowser

/** How long the browser gets to exit after SIGTERM before it is killed outright. */
export const KILL_GRACE_MS = 3_000

/**
 * What the browser is started with. The debugging interface is a pipe (never a port), there are
 * no extensions and no background services, and it keeps to a couple of render processes. Every
 * request goes through SIRUS's own proxy, loopback included (`<-loopback>` takes away Chrome's
 * built-in exception for it), which is where the private-network block is enforced.
 */
export function chromeArgs(profile: string, proxyPort: number): readonly string[] {
  return [
    '--remote-debugging-pipe',
    `--user-data-dir=${profile}`,
    `--proxy-server=http://127.0.0.1:${String(proxyPort)}`,
    '--proxy-bypass-list=<-loopback>',
    '--headless',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    '--disable-sync',
    '--disable-component-update',
    '--disable-background-networking',
    '--disable-default-apps',
    '--disable-breakpad',
    '--disable-dev-shm-usage',
    '--mute-audio',
    '--renderer-process-limit=2',
    '--disable-features=Translate,MediaRouter,OptimizationHints',
    'about:blank',
  ]
}

function pipe(child: ChildProcess, index: number): Readable | Writable {
  const stream = child.stdio[index]
  if (stream === null || stream === undefined) {
    throw new SirusError('tool_failed', 'The browser did not start.')
  }
  return stream
}

/** Start the program with the two extra pipes (fd 3 in, fd 4 out) the debugging pipe uses. */
export function createSpawnLauncher(graceMs: number = KILL_GRACE_MS): Launcher {
  return (executable, args) => {
    const child = spawn(executable, [...args], {
      stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'],
      windowsHide: true,
    })
    const transport = createPipeTransport(pipe(child, 3) as Writable, pipe(child, 4) as Readable)
    let exited = false
    child.on('exit', () => {
      exited = true
      transport.close()
    })
    child.on('error', () => {
      exited = true
      transport.close()
    })
    return {
      transport,
      pid: child.pid,
      kill() {
        if (exited || child.exitCode !== null || child.signalCode !== null) return
        if (child.killed) return
        child.kill('SIGTERM')
        const timer = setTimeout(() => {
          if (!exited) child.kill('SIGKILL')
        }, graceMs)
        timer.unref()
      },
    }
  }
}

export const spawnLauncher: Launcher = createSpawnLauncher()
