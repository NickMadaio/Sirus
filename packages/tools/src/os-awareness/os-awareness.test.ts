import { describe, expect, it } from 'vitest'
import { createFixedClock, createMemoryTraceSink, type ToolContext } from '@sirus/contracts'
import type { ExecFn, ExecResult } from '@sirus/platform'
import { createOsAwarenessTools, type OsAwarenessDeps } from '../index.js'
import { isListable } from './find-files.js'
import {
  formatBytes,
  formatDuration,
  parseAppearance,
  parseBootSeconds,
  parseDisk,
  parseMacOsVersion,
  parseNetworkUp,
  parsePower,
} from './system-parsers.js'
import { parseAppInfo, parseFrontAsn, parseVisibleApps } from './lsappinfo.js'

const HOME = '/Users/tester'
const ctx: ToolContext = {
  signal: new AbortController().signal,
  turnId: 't',
  callId: 'c',
  cwd: HOME,
  trace: createMemoryTraceSink(),
}

const ok = (stdout: string, code = 0): ExecResult => ({ code, stdout, stderr: '' })

type Reply = ExecResult | Error
function fakeExec(replies: Record<string, Reply>): { exec: ExecFn; calls: string[][] } {
  const calls: string[][] = []
  const exec: ExecFn = (command, args) => {
    calls.push([command, ...args])
    const reply = replies[command]
    if (reply === undefined) return Promise.reject(new Error(`no fake for ${command}`))
    return reply instanceof Error ? Promise.reject(reply) : Promise.resolve(reply)
  }
  return { exec, calls }
}

const FRONT = ok('ASN:0x0-0xb57b57:\n')
const INFO = ok('"LSDisplayName"="Notes"\n"CFBundleIdentifier"="com.apple.Notes"\n')

function tools(deps: Partial<OsAwarenessDeps> & Pick<OsAwarenessDeps, 'exec'>) {
  const made = createOsAwarenessTools({
    platform: 'darwin',
    homeDir: HOME,
    clock: createFixedClock(Date.UTC(2026, 11, 9, 21, 0, 0)),
    timeZone: 'UTC',
    ...deps,
  })
  const named = (name: string) => {
    const tool = made.find((t) => t.spec.name === name)
    if (tool === undefined) throw new Error(`no tool ${name}`)
    return tool
  }
  return { run: (name: string, input: unknown = {}) => named(name).run(input, ctx), made }
}

describe('lsappinfo parsers', () => {
  it('reads the front serial, the app info and the visible list', () => {
    expect(parseFrontAsn('ASN:0x0-0xb57b57:\n')).toBe('ASN:0x0-0xb57b57:')
    expect(() => parseFrontAsn('')).toThrow(/no front app/)
    expect(() => parseFrontAsn('rm -rf /')).toThrow()
    expect(parseAppInfo('"LSDisplayName"="Notes"\n"CFBundleIdentifier"="com.apple.Notes"')).toEqual(
      {
        name: 'Notes',
        bundleId: 'com.apple.Notes',
      },
    )
    expect(parseAppInfo('"LSDisplayName"="Tool"').bundleId).toBeUndefined()
    expect(() => parseAppInfo('garbage')).toThrow(/did not name/)
    expect(
      parseVisibleApps('ASN:0x0-0xb57b57-"ChatGPT": ASN:0x0-0x1-"Safari": ASN:0x0-0x2-"Safari":'),
    ).toEqual(['ChatGPT', 'Safari'])
  })
})

describe('system parsers', () => {
  it('parses power and battery', () => {
    const out =
      "Now drawing from 'Battery Power'\n -InternalBattery-0 (id=1)\t79%; discharging; 6:07 remaining present: true\n"
    expect(parsePower(out)).toEqual({
      source: 'Battery Power',
      battery: { percent: 79, state: 'discharging', remaining: '6:07' },
    })
    expect(parsePower("Now drawing from 'AC Power'\n").battery).toBeUndefined()
    expect(parsePower(' -InternalBattery-0\t100%; charged; 0:00 remaining').battery?.state).toBe(
      'charged',
    )
    expect(parsePower(' -InternalBattery-0\t55%; charging; (no estimate) present').battery).toEqual(
      {
        percent: 55,
        state: 'charging',
        remaining: undefined,
      },
    )
  })

  it('parses version, boot time, disk, network and appearance', () => {
    expect(parseMacOsVersion('ProductVersion:\t26.6.2\nBuildVersion:\t25G83')).toBe(
      '26.6.2 (25G83)',
    )
    expect(parseMacOsVersion('ProductVersion: 15.0')).toBe('15.0')
    expect(parseMacOsVersion('nothing')).toBeUndefined()
    expect(parseBootSeconds('{ sec = 1796391301, usec = 874249 } Fri')).toBe(1796391301)
    expect(parseBootSeconds('junk')).toBeUndefined()
    expect(
      parseDisk(
        'Filesystem 1024-blocks Used Available Capacity Mounted on\n/dev/x 1000 900 100 90% /',
      ),
    ).toEqual({ totalBytes: 1024000, freeBytes: 102400 })
    expect(parseDisk('nope')).toBeUndefined()
    expect(parseNetworkUp('Network interfaces: en0\n REACH : flags 0x2 (Reachable)')).toBe(true)
    expect(parseNetworkUp('Network interfaces: en0\n REACH : flags 0x0 (Not Reachable)')).toBe(
      false,
    )
    expect(parseNetworkUp('No IPv4 states found')).toBe(false)
    expect(parseAppearance('Dark\n', 0)).toBe('dark')
    expect(parseAppearance('', 1)).toBe('light')
  })

  it('formats durations and sizes', () => {
    expect(formatDuration(5 * 86400 + 7 * 3600 + 120)).toBe('5 days 7 hours')
    expect(formatDuration(3600)).toBe('1 hour 0 min')
    expect(formatDuration(90)).toBe('1 min')
    expect(formatBytes(83_114_584 * 1024)).toBe('79.3 GB')
    expect(formatBytes(500 * 1024 ** 3)).toBe('500 GB')
  })
})

describe('front_app', () => {
  it('names the app without a title when no helper is given', async () => {
    const { exec, calls } = fakeExec({ lsappinfo: FRONT })
    const second = fakeExec({ lsappinfo: INFO })
    let n = 0
    const both: ExecFn = (c, a, o) => (n++ === 0 ? exec(c, a, o) : second.exec(c, a, o))
    const result = await tools({ exec: both }).run('front_app')
    expect(result.content).toBe('App: Notes\nBundle id: com.apple.Notes')
    expect(calls[0]).toEqual(['lsappinfo', 'front'])
    expect(second.calls[0]).toEqual([
      'lsappinfo', 'info', '-only', 'name', '-only', 'bundleid', 'ASN:0x0-0xb57b57:',
    ]) // prettier-ignore
  })

  it('adds the window title when the caller supplies one, and survives it failing', async () => {
    let n = 0
    const exec: ExecFn = () => Promise.resolve(n++ % 2 === 0 ? FRONT : INFO)
    const withTitle = await tools({
      exec,
      windowTitle: () => Promise.resolve('Shopping list'),
    }).run('front_app')
    expect(withTitle.content).toContain('Window title: Shopping list')
    expect(withTitle.untrusted).toBe(true)
    const broken = await tools({ exec, windowTitle: () => Promise.reject(new Error('no ax')) }).run(
      'front_app',
    )
    expect(broken.ok).toBe(true)
    expect(broken.content).not.toContain('Window title')
  })

  it('reports a failing command as a tool error', async () => {
    const result = await tools({ exec: fakeExec({ lsappinfo: new Error('boom') }).exec }).run(
      'front_app',
    )
    expect(result).toMatchObject({ ok: false, error: { code: 'tool_failed' } })
    const nonZero = await tools({
      exec: fakeExec({ lsappinfo: { code: 1, stdout: '', stderr: 'bad' } }).exec,
    }).run('front_app')
    expect(nonZero.content).toContain('exited with 1: bad')
  })
})

describe('running_apps', () => {
  it('lists names and caps the list', async () => {
    const many = Array.from({ length: 45 }, (_, i) => `ASN:0x0-0x${String(i)}-"App${String(i)}":`)
    const result = await tools({ exec: fakeExec({ lsappinfo: ok(many.join(' ')) }).exec }).run(
      'running_apps',
    )
    expect(result.content.split('\n')).toHaveLength(41)
    expect(result.content).toContain('(5 more not shown)')
    const none = await tools({ exec: fakeExec({ lsappinfo: ok('') }).exec }).run('running_apps')
    expect(none.content).toBe('No visible apps.')
  })
})

describe('system_status', () => {
  const replies = {
    pmset: ok(
      "Now drawing from 'Battery Power'\n -InternalBattery-0\t79%; discharging; 6:07 remaining",
    ),
    sw_vers: ok('ProductVersion:\t26.6.2\nBuildVersion:\t25G83'),
    sysctl: ok(`{ sec = ${String(Date.UTC(2026, 11, 4) / 1000)}, usec = 0 }`),
    df: ok(
      'Filesystem 1024-blocks Used Available Capacity Mounted on\n/dev/x 1000000000 900000000 100000000 90% /',
    ),
    scutil: ok('Network interfaces: en0\n REACH : flags 0x2 (Reachable)'),
    defaults: { code: 1, stdout: '', stderr: 'does not exist' },
  } satisfies Record<string, Reply>

  it('reports everything it can read', async () => {
    const result = await tools({ exec: fakeExec(replies).exec }).run('system_status')
    expect(result.ok).toBe(true)
    expect(result.content).toContain('Local time: Dec 9, 2026, 21:00 (UTC)')
    expect(result.content).toContain(
      'Battery: 79%, discharging, 6:07 remaining. Power source: Battery Power.',
    )
    expect(result.content).toContain('macOS: 26.6.2 (25G83)')
    expect(result.content).toContain('Uptime: 5 days 21 hours')
    expect(result.content).toContain('Free disk space (home volume): 95.4 GB of 954 GB')
    expect(result.content).toContain('Network: connected')
    expect(result.content).toContain('Appearance: light mode')
  })

  it('keeps going when one reading fails, and handles a Mac with no battery', async () => {
    const { exec } = fakeExec({
      ...replies,
      pmset: ok("Now drawing from 'AC Power'\n"),
      sw_vers: new Error('gone'),
    })
    const result = await tools({ exec }).run('system_status')
    expect(result.ok).toBe(true)
    expect(result.content).toContain('Battery: none found. Power source: AC Power.')
    expect(result.content).toContain('macOS version: not available right now')
  })

  it('shows unknowns for output it cannot read', async () => {
    const { exec } = fakeExec({
      ...replies,
      sw_vers: ok('x'),
      sysctl: ok('x'),
      df: ok('x'),
      scutil: ok(''),
      defaults: ok('Dark', 0),
    })
    const { content } = await tools({ exec }).run('system_status')
    expect(content).toContain('macOS: unknown version')
    expect(content).toContain('Uptime: unknown')
    expect(content).toContain('Free disk space: unknown')
    expect(content).toContain('Network: not connected')
    expect(content).toContain('Appearance: dark mode')
  })
})

describe('find_files', () => {
  const listing = [
    `${HOME}/Documents/report.pdf`,
    `${HOME}/Library/Mail/secret.txt`,
    `${HOME}/.ssh/id_rsa`,
    `${HOME}/Projects/.git/config`,
    `${HOME}/Library/Application Support/SIRUS/settings.json`,
    `/etc/hosts`,
    `${HOME}/Desktop/notes.txt`,
    '',
  ].join('\n')

  it('searches the home folder by name, with the query as one argument', async () => {
    const { exec, calls } = fakeExec({ mdfind: ok(listing) })
    const result = await tools({ exec, dataDir: `${HOME}/Library/Application Support/SIRUS` }).run(
      'find_files',
      { query: 'report; rm -rf ~' },
    )
    expect(calls[0]).toEqual(['mdfind', '-onlyin', HOME, '-name', 'report; rm -rf ~'])
    expect(result.content).toBe(`${HOME}/Documents/report.pdf\n${HOME}/Desktop/notes.txt`)
  })

  it('searches the project folder when confined, and quotes content queries', async () => {
    const { exec, calls } = fakeExec({ mdfind: ok(`${HOME}/proj/a.md\n${HOME}/other/b.md`) })
    const result = await tools({ exec, searchRoot: `${HOME}/proj` }).run('find_files', {
      query: 'say "hi" \\ now',
      where: 'content',
    })
    expect(calls[0]).toEqual([
      'mdfind', '-onlyin', `${HOME}/proj`, 'kMDItemTextContent == "say \\"hi\\" \\\\ now"cd',
    ]) // prettier-ignore
    expect(result.content).toBe(`${HOME}/proj/a.md`)
  })

  it('caps results, and says when nothing matched or the search failed', async () => {
    const many = Array.from({ length: 35 }, (_, i) => `${HOME}/f${String(i)}.txt`).join('\n')
    const capped = await tools({ exec: fakeExec({ mdfind: ok(many) }).exec }).run('find_files', {
      query: 'f',
    })
    expect(capped.content.split('\n')).toHaveLength(31)
    expect(capped.content).toContain('(5 more')
    expect(
      (await tools({ exec: fakeExec({ mdfind: ok('') }).exec }).run('find_files', { query: 'x' }))
        .content,
    ).toBe('No matching files.')
    const bad = await tools({ exec: fakeExec({ mdfind: new Error('x') }).exec }).run('find_files', {
      query: 'x',
    })
    expect(bad.ok).toBe(false)
  })

  it('rejects empty queries and filters paths by rule', () => {
    const tool = tools({ exec: fakeExec({}).exec }).made.find((t) => t.spec.name === 'find_files')
    expect(tool?.inputSchema.safeParse({ query: ' ' }).success).toBe(false)
    const deps = { homeDir: HOME, dataDir: '/data' } as OsAwarenessDeps
    expect(isListable('/data/x', HOME, deps)).toBe(false)
    expect(isListable(`${HOME}/a/.b/c`, HOME, deps)).toBe(false)
    expect(isListable(`${HOME}/a/b`, HOME, deps)).toBe(true)
    expect(isListable(`${HOME}x/a`, HOME, deps)).toBe(false)
  })
})

describe('on other systems', () => {
  it('every tool answers "not available" without running anything', async () => {
    const { exec, calls } = fakeExec({})
    const { run, made } = tools({ exec, platform: 'win32' })
    for (const tool of made) {
      const result = await run(tool.spec.name, { query: 'x' })
      expect(result).toMatchObject({ ok: false, error: { code: 'unsupported' } })
      expect(result.content).toContain('not available on this system yet')
    }
    expect(calls).toHaveLength(0)
  })
})
