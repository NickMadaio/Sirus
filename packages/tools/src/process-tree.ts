import { spawn, type ChildProcess } from 'node:child_process'

/** Kill a child and everything it started: the process group on POSIX, `taskkill /T` on Windows. */
export function killTree(child: ChildProcess, platform: NodeJS.Platform): void {
  const pid = child.pid
  if (pid === undefined) return
  if (platform === 'win32') {
    spawn('taskkill', ['/pid', String(pid), '/T', '/F'], { stdio: 'ignore' }).on(
      'error',
      () => undefined,
    )
    return
  }
  try {
    process.kill(-pid, 'SIGKILL')
  } catch {
    child.kill('SIGKILL')
  }
}
