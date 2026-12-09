import { describe, expect, it } from 'vitest'
import { resolveDataDirs, type PathEnv } from './paths.js'

const base = (patch: Partial<PathEnv>): PathEnv => ({
  vars: {},
  platform: 'linux',
  homeDir: '/home/sam',
  ...patch,
})

describe('resolveDataDirs', () => {
  it('uses Application Support on macOS', () => {
    const dirs = resolveDataDirs(base({ platform: 'darwin', homeDir: '/Users/sam' }))
    expect(dirs).toEqual({
      home: '/Users/sam/Library/Application Support/SIRUS',
      profiles: '/Users/sam/Library/Application Support/SIRUS/profiles',
      traces: '/Users/sam/Library/Application Support/SIRUS/traces',
    })
  })

  it('uses %APPDATA% on Windows, falling back to the roaming folder', () => {
    const withAppData = resolveDataDirs(
      base({ platform: 'win32', vars: { APPDATA: 'C:\\Users\\sam\\AppData\\Roaming' } }),
    )
    expect(withAppData.home).toBe('C:\\Users\\sam\\AppData\\Roaming\\SIRUS')
    expect(withAppData.traces).toBe('C:\\Users\\sam\\AppData\\Roaming\\SIRUS\\traces')
    const without = resolveDataDirs(base({ platform: 'win32', homeDir: 'C:\\Users\\sam' }))
    expect(without.home).toBe('C:\\Users\\sam\\AppData\\Roaming\\SIRUS')
  })

  it('uses XDG_DATA_HOME on Linux when it is absolute, else ~/.local/share', () => {
    expect(resolveDataDirs(base({ vars: { XDG_DATA_HOME: '/data' } })).home).toBe('/data/sirus')
    expect(resolveDataDirs(base({})).home).toBe('/home/sam/.local/share/sirus')
    expect(resolveDataDirs(base({ vars: { XDG_DATA_HOME: 'relative' } })).home).toBe(
      '/home/sam/.local/share/sirus',
    )
    expect(resolveDataDirs(base({ vars: { XDG_DATA_HOME: '' } })).home).toBe(
      '/home/sam/.local/share/sirus',
    )
  })

  it.each(['darwin', 'win32', 'linux'] as const)('lets SIRUS_HOME override on %s', (platform) => {
    const dirs = resolveDataDirs(base({ platform, vars: { SIRUS_HOME: '/tmp/x' } }))
    expect(dirs.home).toBe('/tmp/x')
    expect(dirs.profiles).toMatch(/profiles$/)
    expect(dirs.traces).toMatch(/traces$/)
  })
})
