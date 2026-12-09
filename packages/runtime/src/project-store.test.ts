import {
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  symlinkSync,
  writeFileSync,
  existsSync,
} from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { createFixedClock, createSequentialIdGen } from '@sirus/contracts'
import { createProjectStore, GENERAL_PROJECT } from './project-store.js'
import { tempDir } from './testing/harness.js'

function setup() {
  const root = tempDir('projects')
  const home = join(root, 'home')
  const dataDir = join(root, 'data')
  mkdirSync(home)
  mkdirSync(dataDir)
  const store = createProjectStore({
    file: join(dataDir, 'projects.json'),
    env: { home, dataDir, platform: 'darwin' },
    clock: createFixedClock(Date.parse('2026-12-09T10:00:00.000Z'), 1000),
    idGen: createSequentialIdGen(),
  })
  return { root, home, dataDir, store }
}

const rejects = (promise: Promise<unknown>, pattern: RegExp) =>
  expect(promise).rejects.toThrow(pattern)

describe('the General project', () => {
  it('always exists, lives under <home>/SIRUS/General, and is made on first use', async () => {
    const { home, store } = setup()
    const list = await store.list()
    expect(list[0]).toMatchObject({ id: 'general', name: 'General', kind: 'general' })
    expect(list[0]?.folder).toBe(join(home, 'SIRUS', 'General'))
    expect(existsSync(join(home, 'SIRUS', 'General'))).toBe(true)
  })

  it('cannot be removed or renamed', async () => {
    const { store } = setup()
    await rejects(store.remove(GENERAL_PROJECT), /cannot be removed/)
    await rejects(store.rename(GENERAL_PROJECT, 'Other'), /keeps its name/)
  })
})

describe('a named General folder', () => {
  it('is used as given and is not made by the store', async () => {
    const { root, home, dataDir } = setup()
    const named = join(root, 'cwd-not-made')
    const store = createProjectStore({
      file: join(dataDir, 'projects.json'),
      env: { home, dataDir, platform: 'darwin' },
      generalFolder: named,
      clock: createFixedClock(0, 1),
      idGen: createSequentialIdGen(),
    })
    expect((await store.list())[0]?.folder).toBe(named)
    expect(existsSync(named)).toBe(false)
    expect(existsSync(join(home, 'SIRUS'))).toBe(false)
  })
})

describe('create mode', () => {
  it('makes <home>/SIRUS/<name> by default and stores a generated id', async () => {
    const { home, store } = setup()
    const made = await store.create({ mode: 'create', name: '  Site  ' })
    expect(made).toMatchObject({ name: 'Site', kind: 'folder', id: 'proj_1' })
    expect(made.folder).toBe(join(home, 'SIRUS', 'Site'))
    expect(existsSync(made.folder)).toBe(true)
    expect((await store.list()).map((p) => p.id)).toEqual(['general', 'proj_1'])
  })

  it('uses the parent folder when one is given, and accepts an empty existing folder', async () => {
    const { root, store } = setup()
    const parent = join(root, 'elsewhere')
    mkdirSync(join(parent, 'Empty'), { recursive: true })
    const made = await store.create({ mode: 'create', name: 'Empty', parent })
    expect(made.folder).toBe(join(parent, 'Empty'))
  })

  it('refuses a non-empty existing folder, and one that is already a project', async () => {
    const { root, store } = setup()
    const parent = join(root, 'p')
    mkdirSync(join(parent, 'Full'), { recursive: true })
    writeFileSync(join(parent, 'Full', 'a.txt'), 'x')
    await rejects(store.create({ mode: 'create', name: 'Full', parent }), /has files in it/)
    await store.create({ mode: 'create', name: 'Mine', parent })
    await rejects(store.create({ mode: 'create', name: 'Mine', parent }), /already a project/)
  })

  it.each(['', '   ', 'a/b', 'a\\b', 'a:b', 'a\0b', '.hidden', '..'])(
    'rejects the name %j',
    async (name) => {
      const { home, store } = setup()
      await expect(store.create({ mode: 'create', name })).rejects.toThrow()
      expect(readdirSync(home)).toEqual([])
    },
  )

  it('rejects a relative parent and a system parent', async () => {
    const { store } = setup()
    await rejects(store.create({ mode: 'create', name: 'X', parent: 'rel' }), /full path/)
    await rejects(store.create({ mode: 'create', name: 'X', parent: '/' }), /Could not make/)
    await rejects(store.create({ mode: 'create', name: 'X', parent: '/System' }), /system folder/)
  })
})

describe('select mode', () => {
  it('adopts an existing folder, named after it by default', async () => {
    const { root, store } = setup()
    const folder = join(root, 'repo')
    mkdirSync(folder)
    const made = await store.create({ mode: 'select', folder })
    expect(made).toMatchObject({ name: 'repo', folder, kind: 'folder' })
    const named = join(root, 'other')
    mkdirSync(named)
    expect((await store.create({ mode: 'select', folder: named, name: 'Docs' })).name).toBe('Docs')
  })

  it('stores the real path, so a link cannot hide where it leads', async () => {
    const { root, store } = setup()
    const real = join(root, 'real')
    mkdirSync(real)
    symlinkSync(real, join(root, 'link'))
    expect((await store.create({ mode: 'select', folder: join(root, 'link') })).folder).toBe(
      realpathSync(real),
    )
  })

  it('refuses a link that leads to a system folder', async () => {
    const { root, store } = setup()
    symlinkSync('/usr', join(root, 'sneaky'))
    await rejects(store.create({ mode: 'select', folder: join(root, 'sneaky') }), /system folder/)
  })

  it('refuses a missing path, a file, a relative path and the same folder twice', async () => {
    const { root, store } = setup()
    await rejects(store.create({ mode: 'select', folder: join(root, 'nope') }), /no folder/)
    writeFileSync(join(root, 'f.txt'), 'x')
    await rejects(store.create({ mode: 'select', folder: join(root, 'f.txt') }), /not a folder/)
    await rejects(store.create({ mode: 'select', folder: 'rel' }), /full path/)
    const folder = join(root, 'once')
    mkdirSync(folder)
    await store.create({ mode: 'select', folder })
    await rejects(store.create({ mode: 'select', folder }), /already a project/)
  })

  it('refuses the root, home, anything above home, SIRUS data, and system folders', async () => {
    const { root, home, dataDir, store } = setup()
    for (const folder of ['/', home, root, dataDir, '/System', '/Library', '/Applications']) {
      await expect(store.create({ mode: 'select', folder })).rejects.toThrow()
    }
    for (const folder of ['/usr', '/bin', '/etc', '/private', '/Volumes']) {
      if (existsSync(folder)) {
        await expect(store.create({ mode: 'select', folder })).rejects.toThrow()
      }
    }
  })

  it('refuses the General folder itself', async () => {
    const { home, store } = setup()
    const general = await store.generalFolder()
    expect(general).toBe(join(home, 'SIRUS', 'General'))
    await rejects(store.create({ mode: 'select', folder: general }), /already a project/)
  })
})

describe('rename and remove', () => {
  it('rename changes only the name; remove drops the record and leaves the folder', async () => {
    const { store } = setup()
    const made = await store.create({ mode: 'create', name: 'Site' })
    const renamed = await store.rename(made.id, ' New name ')
    expect(renamed).toEqual({ ...made, name: 'New name' })
    await rejects(store.rename(made.id, 'a/b'), /cannot contain/)
    await store.remove(made.id)
    expect((await store.list()).map((p) => p.id)).toEqual(['general'])
    expect(existsSync(made.folder)).toBe(true)
    await rejects(store.remove(made.id), /No project/)
    await rejects(store.rename(made.id, 'x'), /No project/)
  })
})

describe('migration', () => {
  it('gives an unknown id a record named after it that works in the General folder', async () => {
    const { store } = setup()
    const general = await store.generalFolder()
    const migrated = await store.ensure('Inbox')
    expect(migrated).toMatchObject({ id: 'Inbox', name: 'Inbox', kind: 'folder', folder: general })
    expect(await store.ensure('Inbox')).toEqual(migrated)
    expect((await store.list()).map((p) => p.id)).toEqual(['general', 'Inbox'])
    expect(await store.ensure('general')).toMatchObject({ kind: 'general' })
  })

  it('persists records across store instances, atomically', async () => {
    const { dataDir, home, store } = setup()
    const made = await store.create({ mode: 'create', name: 'Keep' })
    const again = createProjectStore({
      file: join(dataDir, 'projects.json'),
      env: { home, dataDir, platform: 'darwin' },
      clock: createFixedClock(0, 1),
      idGen: createSequentialIdGen(),
    })
    expect((await again.list()).map((p) => p.id)).toEqual(['general', made.id])
    expect(readdirSync(dataDir).filter((n) => n.endsWith('.tmp'))).toEqual([])
  })

  it('sets a damaged file aside and carries on with an empty list', async () => {
    const { dataDir, store } = setup()
    writeFileSync(join(dataDir, 'projects.json'), '{not json')
    expect((await store.list()).map((p) => p.id)).toEqual(['general'])
    const aside = readdirSync(dataDir).filter((n) => n.startsWith('projects.json.bad-'))
    expect(aside).toHaveLength(1)
    expect(readFileSync(join(dataDir, aside[0] ?? ''), 'utf8')).toBe('{not json')
    expect(existsSync(join(dataDir, 'projects.json'))).toBe(false)
    expect((await store.create({ mode: 'create', name: 'After' })).id).toBe('proj_1')
  })

  it('sets aside a file that parses but breaks the schema', async () => {
    const { dataDir, store } = setup()
    writeFileSync(join(dataDir, 'projects.json'), JSON.stringify({ projects: [{ id: 1 }] }))
    expect((await store.list()).map((p) => p.id)).toEqual(['general'])
    expect(readdirSync(dataDir).some((n) => n.startsWith('projects.json.bad-'))).toBe(true)
  })

  it('never mints a record for an id that looks like a created project', async () => {
    const { store } = setup()
    const general = await store.ensure('general')
    expect(await store.ensure('proj_gone')).toEqual(general)
    expect((await store.list()).map((p) => p.id)).toEqual(['general'])
  })
})

describe('duplicates and sensitive folders', () => {
  it('compares by real path, ignoring case on macOS', async () => {
    const { root, store } = setup()
    const real = join(root, 'Repo')
    mkdirSync(real)
    symlinkSync(real, join(root, 'alias'))
    await store.create({ mode: 'select', folder: real })
    await rejects(
      store.create({ mode: 'select', folder: join(root, 'alias') }),
      /already a project/,
    )
    await rejects(
      store.create({ mode: 'select', folder: join(root, 'REPO') }),
      /already a project|no folder/,
    )
  })

  it('reports the General folder by its real path', async () => {
    const { root, home, dataDir } = setup()
    const real = join(root, 'real-general')
    mkdirSync(real)
    symlinkSync(real, join(root, 'link-general'))
    const store = createProjectStore({
      file: join(dataDir, 'projects.json'),
      env: { home, dataDir, platform: 'darwin' },
      generalFolder: join(root, 'link-general'),
      clock: createFixedClock(0, 1),
      idGen: createSequentialIdGen(),
    })
    expect(await store.generalFolder()).toBe(real)
    expect((await store.list())[0]?.folder).toBe(real)
    await rejects(store.create({ mode: 'select', folder: real }), /already a project/)
  })

  it.each(['Library/Foo', '.ssh', '.config/app'])('refuses ~/%s', async (sub) => {
    const { home, store } = setup()
    mkdirSync(join(home, sub), { recursive: true })
    await rejects(
      store.create({ mode: 'select', folder: join(home, sub) }),
      /hidden or system folder in your home/,
    )
    await rejects(
      store.create({ mode: 'create', name: 'X', parent: join(home, sub) }),
      /hidden or system folder in your home/,
    )
  })

  it('names a selected folder with no name safely', async () => {
    const { root, store } = setup()
    const odd = join(root, '.hid:den')
    mkdirSync(odd)
    expect((await store.create({ mode: 'select', folder: odd })).name).toBe('hid-den')
    await rejects(store.create({ mode: 'select', folder: join(root, 'x'), name: '.bad' }), /./)
  })
})
