import { describe, expect, it } from 'vitest'
import { appFolders, createInstalledApps } from './installed-apps.js'

const listing = (dirs: Record<string, readonly string[]>) => (dir: string) =>
  dirs[dir] === undefined ? Promise.reject(new Error('ENOENT')) : Promise.resolve(dirs[dir])

describe('installed apps', () => {
  it('lists app names without the .app ending, from every folder that exists', async () => {
    const apps = createInstalledApps({
      folders: ['/Applications', '/Users/x/Applications', '/missing'],
      readDir: listing({
        '/Applications': ['Claude.app', 'Spotify.app', 'Utilities', '.DS_Store'],
        '/Users/x/Applications': ['Notes.app', 'Claude.app'],
      }),
      now: () => 0,
    })
    expect([...(await apps.names())].sort()).toEqual(['Claude', 'Notes', 'Spotify'])
  })

  it('scans once for concurrent calls on a cold cache', async () => {
    let reads = 0
    const apps = createInstalledApps({
      folders: ['/Applications'],
      readDir: () => {
        reads += 1
        return Promise.resolve(['A.app'])
      },
      now: () => 0,
    })
    await Promise.all([apps.names(), apps.names(), apps.names()])
    expect(reads).toBe(1)
  })

  it('reads again only after the cache has expired', async () => {
    let reads = 0
    let time = 0
    const apps = createInstalledApps({
      folders: ['/Applications'],
      readDir: () => {
        reads += 1
        return Promise.resolve(['A.app'])
      },
      now: () => time,
      ttlMs: 1000,
    })
    await apps.names()
    time = 999
    await apps.names()
    expect(reads).toBe(1)
    time = 1000
    await apps.names()
    expect(reads).toBe(2)
  })

  it('has no names when no folder can be read', async () => {
    const apps = createInstalledApps({
      folders: ['/nope'],
      readDir: () => Promise.reject(new Error('EACCES')),
      now: () => 0,
    })
    expect(await apps.names()).toEqual([])
  })

  it('names the usual application folders, including the home one', () => {
    expect(appFolders('/Users/x')).toContain('/Users/x/Applications')
    expect(appFolders('/Users/x')).toContain('/Applications')
  })
})
