import { mkdirSync, writeFileSync, readFileSync, existsSync, realpathSync } from 'node:fs'
import { join } from 'node:path'
import { locatorFilePath } from '@sirus/memory'
import { describe, expect, it } from 'vitest'
import {
  applySetupBrain,
  checkBrainPath,
  defaultBrainPath,
  expandHome,
  findSetupBrain,
} from './brain-step.js'
import { baseSettings, testDeps } from './testing/fakes.js'

function withDocuments() {
  const deps = testDeps()
  mkdirSync(join(deps.homeDir, 'Documents'), { recursive: true })
  return deps
}

describe('finding the brain', () => {
  it('finds nothing on a clean account, and does not scan unless asked', async () => {
    const deps = withDocuments()
    const hidden = join(deps.homeDir, 'Documents', 'Notes')
    const create = await applySetupBrain(deps, baseSettings, { action: 'create', path: hidden })
    // Forget it from settings and the locator: only the scan can find it now.
    const noLocator = { ...deps, env: { XDG_DATA_HOME: join(deps.homeDir, 'elsewhere') } }
    const quiet = await findSetupBrain(noLocator, baseSettings, false)
    expect(quiet).toMatchObject({ status: 'none', scanned: false, candidates: [] })
    const scanned = await findSetupBrain(noLocator, baseSettings, true)
    expect(scanned).toMatchObject({ status: 'found', scanned: true })
    expect(realpathSync(scanned.brain?.path ?? '')).toBe(realpathSync(create.done.brain.path))
  })

  it('lists other brains and notes folders even when one is already in use', async () => {
    const deps = withDocuments()
    const mine = join(deps.homeDir, 'Documents', 'Brain')
    const made = await applySetupBrain(deps, baseSettings, { action: 'create', path: mine })
    const other = join(deps.homeDir, 'Desktop', 'Shared')
    await applySetupBrain(deps, made.settings, { action: 'create', path: other })
    const forgotten = { ...made.settings }
    const found = await findSetupBrain(deps, forgotten, true)
    expect(found.status).toBe('found')
    const paths = found.candidates.map((item) => realpathSync(item.path))
    expect(paths).toContain(realpathSync(other))
    expect(paths).toContain(realpathSync(mine))
    const quiet = await findSetupBrain(deps, forgotten, false)
    expect(quiet.candidates).toEqual([])
  })

  it('offers a default folder inside Documents', async () => {
    const deps = withDocuments()
    const result = await findSetupBrain(deps, baseSettings, false)
    expect(result.defaultPath).toBe(defaultBrainPath(deps))
    expect(result.defaultPath).toBe(join(deps.homeDir, 'Documents', 'Brain'))
  })

  it('finds the brain saved in settings', async () => {
    const deps = withDocuments()
    const made = await applySetupBrain(deps, baseSettings, {
      action: 'create',
      path: join(deps.homeDir, 'Documents', 'Brain'),
    })
    const found = await findSetupBrain(deps, made.settings, false)
    expect(found).toMatchObject({ status: 'found' })
    expect(found.brain).toMatchObject({ mode: 'created', readOnly: false })
  })

  it('says a saved brain is unavailable, and does not offer to create over it', async () => {
    const deps = withDocuments()
    const settings = { ...baseSettings, brainPath: join(deps.homeDir, 'gone') }
    const result = await findSetupBrain(deps, settings, false)
    expect(result.status).toBe('unavailable')
    expect(result.unavailablePath).toBe(join(deps.homeDir, 'gone'))
  })

  it('mentions sync when Documents lives in a synced folder', async () => {
    const deps = testDeps({
      brainFs: {
        stat: () => Promise.resolve(null),
        readFile: () => Promise.reject(new Error('none')),
        readdir: () => Promise.resolve([]),
        isWritable: () => Promise.resolve(true),
        realpath: () =>
          Promise.resolve('/x/Library/Mobile Documents/com~apple~CloudDocs/Documents'),
      },
    })
    const result = await findSetupBrain(deps, baseSettings, false)
    expect(result.syncNote).toContain('iCloud')
  })
})

describe('creating, adopting and locating', () => {
  it('creates a brain, saves its path, and writes the shared locator', async () => {
    const deps = withDocuments()
    const target = join(deps.homeDir, 'Documents', 'Brain')
    const { done, settings } = await applySetupBrain(deps, baseSettings, {
      action: 'create',
      path: target,
    })
    expect(settings.brainPath).toBe(done.brain.path)
    expect(done.locator).toBe('written')
    const locator = locatorFilePath({ platform: 'linux', home: deps.homeDir, env: {} })
    expect(JSON.parse(readFileSync(locator, 'utf8'))).toMatchObject({ updatedBy: 'sirus' })
    expect(baseSettings.brainPath).toBeUndefined()
  })

  it('will not create over a folder that has files', async () => {
    const deps = withDocuments()
    const target = join(deps.homeDir, 'Documents', 'Notes')
    mkdirSync(target)
    writeFileSync(join(target, 'a.md'), 'hello')
    await expect(
      applySetupBrain(deps, baseSettings, { action: 'create', path: target }),
    ).rejects.toThrow(/not empty/)
  })

  it('adopts a notes folder without touching its files', async () => {
    const deps = withDocuments()
    const target = join(deps.homeDir, 'Documents', 'Notes')
    mkdirSync(target)
    writeFileSync(join(target, 'a.md'), 'hello')
    const { done } = await applySetupBrain(deps, baseSettings, { action: 'adopt', path: target })
    expect(done.brain.mode).toBe('adopted')
    expect(done.notes.join(' ')).toContain('not moved')
    expect(readFileSync(join(target, 'a.md'), 'utf8')).toBe('hello')
  })

  it('locates a brain by hand, and refuses a folder that is not one', async () => {
    const deps = withDocuments()
    const target = join(deps.homeDir, 'Elsewhere')
    await applySetupBrain(deps, baseSettings, { action: 'create', path: target })
    const located = await applySetupBrain(deps, baseSettings, { action: 'locate', path: target })
    expect(located.done.brain.mode).toBe('created')
    const plain = join(deps.homeDir, 'Plain')
    mkdirSync(plain)
    await expect(
      applySetupBrain(deps, baseSettings, { action: 'locate', path: plain }),
    ).rejects.toThrow(/valid brain/)
    expect(existsSync(join(plain, '.brain'))).toBe(false)
  })
})

describe('the path the user types', () => {
  it('expands ~ to the home folder', () => {
    expect(expandHome('~/Brain', '/home/u')).toBe(join('/home/u', 'Brain'))
    expect(expandHome('~', '/home/u')).toBe('/home/u')
    expect(expandHome('/abs/path', '/home/u')).toBe('/abs/path')
  })

  it('refuses relative paths and anything inside the SIRUS data folder', async () => {
    const deps = testDeps()
    await expect(checkBrainPath(deps, 'Brain')).rejects.toThrow(/full folder path/)
    await expect(checkBrainPath(deps, join(deps.dataDir, 'brain'))).rejects.toThrow(/data folder/)
    await expect(checkBrainPath(deps, deps.dataDir)).rejects.toThrow(/data folder/)
    const other = join(`${deps.dataDir}-other`)
    expect(await checkBrainPath(deps, other)).toBe(other)
  })
})
