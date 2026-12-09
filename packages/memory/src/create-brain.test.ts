import { promises as fsp } from 'node:fs'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { adoptBrain, createBrain, locateBrain } from './create-brain.js'
import { locatorFilePath, readLocator, writeLocator } from './locator.js'
import { BrainMarkerSchema, readMarker } from './marker.js'
import { nodeBrainFs } from './brain-fs.js'
import { cleanupTemp, fixedClock, hashTree, tempDir } from './test-helpers.js'

afterEach(cleanupTemp)

describe('locatorFilePath', () => {
  const env = { LOCALAPPDATA: 'C:\\Users\\a\\AppData\\Local', XDG_DATA_HOME: '/xdg' }
  it('picks the per-OS location from injected home and env', () => {
    expect(locatorFilePath({ platform: 'darwin', home: '/h', env })).toBe(
      '/h/Library/Application Support/SharedBrain/locator.json',
    )
    expect(locatorFilePath({ platform: 'win32', home: 'C:\\Users\\a', env })).toBe(
      'C:\\Users\\a\\AppData\\Local\\SharedBrain\\locator.json',
    )
    expect(locatorFilePath({ platform: 'linux', home: '/h', env })).toBe(
      '/xdg/SharedBrain/locator.json',
    )
    expect(locatorFilePath({ platform: 'linux', home: '/h', env: {} })).toBe(
      '/h/.local/share/SharedBrain/locator.json',
    )
    expect(locatorFilePath({ platform: 'win32', home: 'C:\\Users\\a', env: {} })).toContain(
      'AppData',
    )
  })
  it('ignores an invalid locator file', async () => {
    const dir = await tempDir()
    await fsp.writeFile(path.join(dir, 'l.json'), '{"path":1}')
    expect(await readLocator(path.join(dir, 'l.json'))).toBeNull()
    await fsp.writeFile(path.join(dir, 'l.json'), 'nope')
    expect(await readLocator(path.join(dir, 'l.json'))).toBeNull()
  })
})

describe('createBrain', () => {
  it('writes schema v1, the marker and the locator', async () => {
    const dir = await tempDir()
    const locatorFile = path.join(dir, 'home', 'locator.json')
    const { brain, locator } = await createBrain(path.join(dir, 'Brain'), {
      locatorFile,
      clock: fixedClock,
    })
    for (const d of [
      'Inbox',
      'Projects',
      'Areas',
      'Resources',
      'Daily',
      'Agents/Sessions',
      '.brain',
    ]) {
      expect((await fsp.stat(path.join(brain.root, d))).isDirectory()).toBe(true)
    }
    await fsp.stat(path.join(brain.root, 'Agents/README.md'))
    await fsp.stat(path.join(brain.root, 'Agents/Facts.md'))
    const read = await readMarker(nodeBrainFs, brain.root)
    expect(read.kind === 'ok' && BrainMarkerSchema.safeParse(read.marker).success).toBe(true)
    expect(brain.marker).toMatchObject({
      mode: 'created',
      createdBy: 'sirus',
      lastSeenPath: brain.root,
    })
    expect(locator).toBe('written')
    expect(await readLocator(locatorFile)).toMatchObject({
      path: brain.root,
      brainId: brain.marker.id,
    })
  })

  it('refuses a non-empty folder but accepts one holding only .DS_Store', async () => {
    const dir = await tempDir()
    await fsp.writeFile(path.join(dir, 'note.md'), 'mine')
    await expect(createBrain(dir)).rejects.toThrow(/not empty/)
    const other = path.join(dir, 'other')
    await fsp.mkdir(other)
    await fsp.writeFile(path.join(other, '.DS_Store'), '')
    await expect(createBrain(other)).resolves.toBeDefined()
  })

  it('does not replace a locator that already points at a valid brain', async () => {
    const dir = await tempDir()
    const locatorFile = path.join(dir, 'l.json')
    const first = await createBrain(path.join(dir, 'A'), { locatorFile })
    const second = await createBrain(path.join(dir, 'B'), { locatorFile })
    expect(second.locator).toBe('kept-existing')
    expect((await readLocator(locatorFile))?.brainId).toBe(first.brain.marker.id)
  })

  it('replaces a locator whose brain is gone, and reports a failed write', async () => {
    const dir = await tempDir()
    const locatorFile = path.join(dir, 'l.json')
    await writeLocator(locatorFile, {
      path: path.join(dir, 'gone'),
      brainId: '3f2a9c1e-6b7d-4e8f-9a0b-1c2d3e4f5a6b',
      updatedBy: 'orion',
      updatedAt: '2026-12-08T21:40:00Z',
    })
    expect((await createBrain(path.join(dir, 'A'), { locatorFile })).locator).toBe('written')
    const blocked = path.join(dir, 'file')
    await fsp.writeFile(blocked, 'x')
    expect(
      (await createBrain(path.join(dir, 'B'), { locatorFile: path.join(blocked, 'l.json') }))
        .locator,
    ).toBe('failed')
    expect((await createBrain(path.join(dir, 'C'))).locator).toBe('skipped')
  })
})

describe('adoptBrain', () => {
  async function vault(): Promise<string> {
    const dir = await tempDir()
    const root = path.join(dir, 'Vault')
    await fsp.mkdir(path.join(root, 'Daily'), { recursive: true })
    await fsp.mkdir(path.join(root, '.obsidian'))
    await fsp.writeFile(
      path.join(root, 'Daily', '2026-01-01.md'),
      '---\nfoo: bar\r\n---\r\nhello\r\n',
    )
    await fsp.writeFile(path.join(root, 'Idea.md'), 'my idea [[Daily/2026-01-01]]')
    await fsp.writeFile(path.join(root, '.obsidian', 'app.json'), '{}')
    await fsp.writeFile(path.join(root, 'bin.dat'), Buffer.from([0, 255, 1, 2]))
    return root
  }

  it('adds only Agents/ and .brain/ and leaves every other byte alone', async () => {
    const root = await vault()
    const before = await hashTree(root)
    const { brain } = await adoptBrain(root, { locatorFile: path.join(root, '..', 'l.json') })
    const after = await hashTree(root)
    const added = Object.keys(after).filter((p) => !(p in before))
    expect(added.every((p) => p.startsWith('Agents') || p.startsWith('.brain'))).toBe(true)
    for (const [p, hash] of Object.entries(before)) expect(after[p]).toBe(hash)
    expect(brain.marker.mode).toBe('adopted')
  })

  it('uses "SIRUS Agents" when Agents already exists, and refuses an existing brain', async () => {
    const root = await vault()
    await fsp.mkdir(path.join(root, 'Agents'))
    const before = await hashTree(root)
    const { brain } = await adoptBrain(root)
    expect(brain.marker.agentsDir).toBe('SIRUS Agents')
    const after = await hashTree(root)
    for (const [p, hash] of Object.entries(before)) expect(after[p]).toBe(hash)
    await expect(adoptBrain(root)).rejects.toThrow(/already/)
    await expect(adoptBrain(path.join(root, 'missing'))).rejects.toThrow(/not a folder/)
  })
})

describe('locateBrain', () => {
  it('validates, updates lastSeenPath and records the locator', async () => {
    const dir = await tempDir()
    const { brain } = await createBrain(path.join(dir, 'A'))
    const moved = path.join(dir, 'B')
    await fsp.rename(brain.root, moved)
    const locatorFile = path.join(dir, 'l.json')
    const result = await locateBrain(moved, { locatorFile, clock: fixedClock })
    expect(result.brain.marker.lastSeenPath).toBe(moved)
    expect((await readLocator(locatorFile))?.path).toBe(moved)
  })

  it('rejects a folder that is not a brain', async () => {
    const dir = await tempDir()
    await expect(locateBrain(dir)).rejects.toThrow(/valid brain/)
  })

  it('does not write to a read-only (newer) brain', async () => {
    const dir = await tempDir()
    const { brain } = await createBrain(path.join(dir, 'A'))
    await fsp.writeFile(
      path.join(brain.root, '.brain/brain.json'),
      JSON.stringify({ ...brain.marker, minWriterVersion: 9, lastSeenPath: '/old' }),
    )
    const result = await locateBrain(brain.root, { locatorFile: path.join(dir, 'l.json') })
    expect(result).toMatchObject({ locator: 'skipped', brain: { readOnly: true } })
    expect((await readMarker(nodeBrainFs, brain.root)).kind).toBe('ok')
  })
})
