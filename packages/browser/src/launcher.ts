import { spawn, type ChildProcess } from 'node:child_process'
import type { Readable, Writable } from 'node:stream'
import { SirusError } from '@sirus/contracts'
import type { CdpTransport } from './cdp-client.js'
import { createPipeTransport } from './pipe-transport.js'

export interface LaunchedBrowser {
  readonly transport: CdpTransport
  /** Stop the process (it may already be gone). */
  kill(): void
}

export type Launcher = (executable: string, args: readonly string[]) => LaunchedBrowser

/**
 * What the browser is started with. The debugging interface is a pipe (never a port), there are
 * no extensions and no background services, and it keeps to a couple of render processes.
 */
export function chromeArgs(profile: string): readonly string[] {
  return [
    '--remote-debugging-pipe',
    `--user-data-dir=${profile}`,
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
export const spawnLauncher: Launcher = (executable, args) => {
  const child = spawn(executable, [...args], {
    stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'],
    windowsHide: true,
  })
  const transport = createPipeTransport(pipe(child, 3) as Writable, pipe(child, 4) as Readable)
  child.on('exit', () => {
    transport.close()
  })
  child.on('error', () => {
    transport.close()
  })
  return {
    transport,
    kill() {
      if (child.exitCode === null && !child.killed) child.kill()
    },
  }
}
