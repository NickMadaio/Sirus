import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ExecFn } from '@sirus/web'
import {
  cleanupLeftover,
  removePidFile,
  systemProcessTable,
  writePidFile,
  type ProcessTable,
} from './leftover.js'
import { browserRoot, pidFilePath } from './paths.js'

let dataDir: string
beforeEach(async () => {
  dataDir = await mkdtemp(join(tmpdir(), 'sirus-leftover-'))
})
afterEach(async () => {
  await rm(dataDir, { recursive: true, force: true })
})

/** A fake process table: pid -> command line. */
function table(rows: Record<number, string>): ProcessTable & { killed: [number, string][] } {
  const killed: [number, string][] = []
  return {
    killed,
    commandOf: (pid) => Promise.resolve(rows[pid]),
    kill: (pid, signal) => {
      killed.push([pid, signal])
    },
  }
}

/** An owner pid no fake process table lists: the SIRUS process that crashed. */
const DEAD = 999_999

const program = () => join(browserRoot(dataDir), '131.0.1.2/shell/chrome-headless-shell')

describe('cleanupLeftover', () => {
  it('kills a browser left running by a crash, after checking it is our program', async () => {
    await writePidFile(dataDir, 4242, program(), DEAD)
    const rows = table({ 4242: `${program()} --headless --remote-debugging-pipe` })
    expect(await cleanupLeftover(dataDir, rows)).toBe(true)
    expect(rows.killed).toEqual([[4242, 'SIGKILL']])
    await expect(readdir(browserRoot(dataDir))).resolves.not.toContain('browser.pid')
  })

  it('never kills a process whose program is not ours, even with the same pid', async () => {
    await writePidFile(dataDir, 4242, program(), DEAD)
    const reused = table({ 4242: '/Applications/Mail.app/Contents/MacOS/Mail' })
    expect(await cleanupLeftover(dataDir, reused)).toBe(false)
    expect(reused.killed).toEqual([])
    const prefixOnly = table({ 4242: `${program()}-other --x` })
    await writePidFile(dataDir, 4242, program(), DEAD)
    expect(await cleanupLeftover(dataDir, prefixOnly)).toBe(false)
    expect(prefixOnly.killed).toEqual([])
  })

  it('ignores a pid file naming a program outside the browser folder, or one that is unreadable', async () => {
    await writePidFile(dataDir, 7, '/usr/bin/ssh', DEAD)
    const rows = table({ 7: '/usr/bin/ssh host' })
    expect(await cleanupLeftover(dataDir, rows)).toBe(false)
    expect(rows.killed).toEqual([])
    await writeFile(pidFilePath(dataDir), 'garbage')
    expect(await cleanupLeftover(dataDir, rows)).toBe(false)
    expect(await cleanupLeftover(dataDir, rows)).toBe(false)
  })

  it('does nothing for a process that is gone, and clears old throwaway profiles', async () => {
    await mkdir(join(browserRoot(dataDir), 'run-abc'), { recursive: true })
    await mkdir(join(browserRoot(dataDir), '131.0.1.2'), { recursive: true })
    await writePidFile(dataDir, 99, program(), DEAD)
    expect(await cleanupLeftover(dataDir, table({}))).toBe(false)
    expect(await readdir(browserRoot(dataDir))).toEqual(['131.0.1.2'])
  })

  it('survives a kill that fails', async () => {
    await writePidFile(dataDir, 5, program(), DEAD)
    const rows = table({ 5: program() })
    const failing = {
      ...rows,
      kill: () => {
        throw new Error('ESRCH')
      },
    }
    expect(await cleanupLeftover(dataDir, failing)).toBe(false)
  })

  it('leaves alone a browser whose SIRUS process is still running', async () => {
    await mkdir(join(browserRoot(dataDir), 'run-live'), { recursive: true })
    await writePidFile(dataDir, 4242, program(), 300)
    const rows = table({ 300: 'node sirus-server', 4242: program() })
    expect(await cleanupLeftover(dataDir, rows)).toBe(false)
    expect(rows.killed).toEqual([])
    expect(await readdir(browserRoot(dataDir))).toEqual(['browser.pid', 'run-live'])
  })

  it('removes the pid file on a clean stop', async () => {
    await writePidFile(dataDir, 5, program(), DEAD)
    await removePidFile(dataDir)
    await removePidFile(dataDir)
    await expect(readdir(browserRoot(dataDir))).resolves.toEqual([])
  })
})

describe('systemProcessTable', () => {
  it('asks ps for the command line of one pid', async () => {
    const exec = vi.fn<ExecFn>(() =>
      Promise.resolve({ code: 0, stdout: '/x/chrome --headless\n', stderr: '' }),
    )
    const rows = systemProcessTable('darwin', exec)
    expect(await rows.commandOf(12)).toBe('/x/chrome --headless')
    expect(exec).toHaveBeenCalledWith('ps', ['-o', 'args=', '-p', '12'], expect.anything())
  })

  it('reports no process when ps finds none or fails, and never runs ps on Windows', async () => {
    const empty = systemProcessTable('linux', () =>
      Promise.resolve({ code: 1, stdout: '', stderr: '' }),
    )
    expect(await empty.commandOf(12)).toBeUndefined()
    const broken = systemProcessTable('linux', () => Promise.reject(new Error('no ps')))
    expect(await broken.commandOf(12)).toBeUndefined()
    const exec = vi.fn<ExecFn>()
    expect(await systemProcessTable('win32', exec).commandOf(12)).toBeUndefined()
    expect(exec).not.toHaveBeenCalled()
  })

  it('sends signals through process.kill', () => {
    const spy = vi.spyOn(process, 'kill').mockImplementation(() => true)
    systemProcessTable('darwin').kill(77, 'SIGKILL')
    expect(spy).toHaveBeenCalledWith(77, 'SIGKILL')
    spy.mockRestore()
  })
})
