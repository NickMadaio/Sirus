import { describe, expect, it } from 'vitest'
import { createPlatform } from './platform.js'
import type { ExecFn, ExecOptions } from './types.js'

interface Call {
  readonly command: string
  readonly args: readonly string[]
  readonly options: ExecOptions | undefined
}

function fakeExec(stdout = '', code: number | null = 0): { exec: ExecFn; calls: Call[] } {
  const calls: Call[] = []
  const exec: ExecFn = (command, args, options) => {
    calls.push({ command, args, options })
    return Promise.resolve({ code, stdout, stderr: code === 0 ? '' : 'boom' })
  }
  return { exec, calls }
}

const mac = { platform: 'darwin', homeDir: '/Users/x' } as const
const win = { platform: 'win32', homeDir: 'C:\\Users\\x' } as const
const linux = { platform: 'linux', homeDir: '/home/x' } as const

describe('appDataDir', () => {
  it.each([
    [mac, {}, '/Users/x/Library/Application Support/SIRUS'],
    [win, { APPDATA: 'C:\\Roaming' }, 'C:\\Roaming\\SIRUS'],
    [win, {}, 'C:\\Users\\x\\AppData\\Roaming\\SIRUS'],
    [linux, { XDG_DATA_HOME: '/xdg' }, '/xdg/sirus'],
    [linux, { XDG_DATA_HOME: 'relative' }, '/home/x/.local/share/sirus'],
    [linux, {}, '/home/x/.local/share/sirus'],
    [linux, { SIRUS_HOME: '/custom' }, '/custom'],
    [mac, { SIRUS_HOME: '' }, '/Users/x/Library/Application Support/SIRUS'],
  ] as const)('%j %j -> %s', (os, env, expected) => {
    expect(createPlatform({ os, env }).appDataDir()).toBe(expected)
  })

  it('defaults to the real process settings', () => {
    expect(createPlatform().appDataDir().length).toBeGreaterThan(0)
  })
})

describe('clipboard', () => {
  it('uses pbpaste and pbcopy on macOS', async () => {
    const { exec, calls } = fakeExec('hello')
    const platform = createPlatform({ os: mac, env: {}, exec })
    expect(await platform.clipboard.read()).toBe('hello')
    await platform.clipboard.write('copy me')
    expect(calls.map((c) => c.command)).toEqual(['pbpaste', 'pbcopy'])
    expect(calls[1]?.options?.input).toBe('copy me')
    expect(calls[1]?.options?.timeoutMs).toBeGreaterThan(0)
  })

  it('uses PowerShell on Windows', async () => {
    const { exec, calls } = fakeExec('x')
    const platform = createPlatform({ os: win, env: {}, exec })
    await platform.clipboard.read()
    await platform.clipboard.write('t')
    expect(calls.map((c) => c.command)).toEqual(['powershell', 'powershell'])
    expect(calls[0]?.args.join(' ')).toContain('Get-Clipboard')
    expect(calls[1]?.args.join(' ')).toContain('Set-Clipboard')
  })

  it('uses wl-clipboard under Wayland and xclip otherwise', async () => {
    const wayland = fakeExec()
    const platformA = createPlatform({
      os: linux,
      env: { WAYLAND_DISPLAY: 'w0' },
      exec: wayland.exec,
    })
    await platformA.clipboard.read()
    await platformA.clipboard.write('t')
    expect(wayland.calls.map((c) => c.command)).toEqual(['wl-paste', 'wl-copy'])
    const x11 = fakeExec()
    const platformB = createPlatform({ os: linux, env: {}, exec: x11.exec })
    await platformB.clipboard.read()
    await platformB.clipboard.write('t')
    expect(x11.calls.map((c) => c.command)).toEqual(['xclip', 'xclip'])
  })

  it('throws tool_failed when the command fails', async () => {
    const { exec } = fakeExec('', 1)
    const platform = createPlatform({ os: mac, env: {}, exec })
    await expect(platform.clipboard.read()).rejects.toMatchObject({ code: 'tool_failed' })
    await expect(platform.clipboard.write('x')).rejects.toThrow(/boom/)
  })

  it('reports an exit code without stderr detail', async () => {
    const exec: ExecFn = () => Promise.resolve({ code: null, stdout: '', stderr: '' })
    const platform = createPlatform({ os: mac, env: {}, exec })
    await expect(platform.clipboard.read()).rejects.toThrow(/null$/)
  })
})

describe('openPath', () => {
  it.each([
    [mac, 'open'],
    [win, 'cmd'],
    [linux, 'xdg-open'],
  ] as const)('%j opens with %s', async (os, command) => {
    const { exec, calls } = fakeExec()
    await createPlatform({ os, env: {}, exec }).openPath('/some/file')
    expect(calls[0]?.command).toBe(command)
    expect(calls[0]?.args).toContain('/some/file')
  })
})
