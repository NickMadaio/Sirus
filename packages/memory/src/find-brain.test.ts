import { promises as fsp } from 'node:fs'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { nodeBrainFs, type BrainFs } from './brain-fs.js'
import { createBrain } from './create-brain.js'
import { findBrain } from './find-brain.js'
import { writeLocator } from './locator.js'
import { readMarker, writeMarker } from './marker.js'
import { cleanupTemp, fixedClock, tempDir } from './test-helpers.js'

afterEach(cleanupTemp)

interface World {
  readonly base: string
  readonly locator: string
}

async function world(): Promise<World> {
  const base = await tempDir()
  return { base, locator: path.join(base, 'home', 'locator.json') }
}

async function point(w: World, brainRoot: string, id: string): Promise<void> {
  await writeLocator(w.locator, {
    path: brainRoot,
    brainId: id,
    updatedBy: 'orion',
    updatedAt: new Date(fixedClock.now()).toISOString(),
  })
}

async function mk(w: World, name: string) {
  const { brain } = await createBrain(path.join(w.base, name))
  return brain
}

describe('findBrain: order', () => {
  it('finds nothing in an empty world', async () => {
    const w = await world()
    const result = await findBrain({ locator: w.locator, scanRoots: [w.base] })
    expect(result.status).toBe('none')
  })

  it('uses settings, and the locator when settings are absent', async () => {
    const w = await world()
    const brain = await mk(w, 'A')
    const viaSettings = await findBrain({
      settingsPath: brain.root,
      locator: w.locator,
      scanRoots: [],
    })
    expect(viaSettings).toMatchObject({ status: 'found', source: 'settings' })
    await point(w, brain.root, brain.marker.id)
    const viaLocator = await findBrain({ locator: w.locator, scanRoots: [] })
    expect(viaLocator).toMatchObject({ status: 'found', source: 'locator' })
  })

  it('settings and locator agreeing is a plain hit', async () => {
    const w = await world()
    const brain = await mk(w, 'A')
    await point(w, brain.root, brain.marker.id)
    const result = await findBrain({ settingsPath: brain.root, locator: w.locator, scanRoots: [] })
    expect(result).toMatchObject({
      status: 'found',
      reason: expect.stringContaining('agree') as string,
    })
  })

  it('falls through an invalid saved path to the scan', async () => {
    const w = await world()
    const brain = await mk(w, 'docs/A')
    await fsp.mkdir(path.join(w.base, 'plain'))
    const result = await findBrain({
      settingsPath: path.join(w.base, 'plain'),
      locator: w.locator,
      scanRoots: [w.base],
    })
    expect(result).toMatchObject({ status: 'found', source: 'scan' })
    expect(result.status === 'found' && result.brain.root).toBe(brain.root)
  })

  it('scan skips node_modules, Library and hidden folders and respects depth', async () => {
    const w = await world()
    await mk(w, 'node_modules/B')
    await mk(w, 'Library/B')
    await mk(w, '.hidden/B')
    await mk(w, 'a/b/c/B')
    const result = await findBrain({ locator: w.locator, scanRoots: [w.base] })
    expect(result.status).toBe('none')
  })

  it('lists several scan hits for the user to pick', async () => {
    const w = await world()
    await mk(w, 'A')
    await mk(w, 'B')
    const result = await findBrain({ locator: w.locator, scanRoots: [w.base] })
    expect(result).toMatchObject({ status: 'choose', why: 'multiple-found' })
    expect(result.status === 'choose' && result.candidates).toHaveLength(2)
  })
})

describe('findBrain: the 06 section 3.2 table', () => {
  it('same-id copies: prefers the one whose lastSeenPath matches', async () => {
    const w = await world()
    const original = await mk(w, 'A')
    const copy = path.join(w.base, 'A-copy')
    await fsp.cp(original.root, copy, { recursive: true })
    await point(w, copy, original.marker.id)
    const result = await findBrain({
      settingsPath: original.root,
      locator: w.locator,
      scanRoots: [],
    })
    expect(result.status === 'found' && result.brain.root).toBe(original.root)
  })

  it('same-id copies that both look current: asks, never auto-picks', async () => {
    const w = await world()
    const original = await mk(w, 'A')
    const copy = path.join(w.base, 'A-copy')
    await fsp.cp(original.root, copy, { recursive: true })
    const read = await readMarker(nodeBrainFs, copy)
    if (read.kind !== 'ok') throw new Error('marker')
    await writeMarker(copy, { ...read.marker, lastSeenPath: copy })
    await point(w, copy, original.marker.id)
    const result = await findBrain({
      settingsPath: original.root,
      locator: w.locator,
      scanRoots: [],
    })
    expect(result).toMatchObject({ status: 'choose', why: 'same-id-copies' })
  })

  it('different ids: asks, and leaves both untouched', async () => {
    const w = await world()
    const a = await mk(w, 'A')
    const b = await mk(w, 'B')
    await point(w, b.root, b.marker.id)
    const before = await fsp.readFile(path.join(b.root, '.brain/brain.json'), 'utf8')
    const result = await findBrain({ settingsPath: a.root, locator: w.locator, scanRoots: [] })
    expect(result).toMatchObject({ status: 'choose', why: 'different-brains' })
    expect(await fsp.readFile(path.join(b.root, '.brain/brain.json'), 'utf8')).toBe(before)
  })

  it('an unavailable saved path is unavailable, even when the locator has another brain', async () => {
    const w = await world()
    const b = await mk(w, 'B')
    await point(w, b.root, b.marker.id)
    const gone = path.join(w.base, 'Volumes', 'unplugged', 'Brain')
    const result = await findBrain({ settingsPath: gone, locator: w.locator, scanRoots: [w.base] })
    expect(result).toMatchObject({ status: 'unavailable', path: gone, source: 'settings' })
    await expect(fsp.stat(gone)).rejects.toThrow()
  })

  it('an unavailable locator path with nothing else is unavailable, not none', async () => {
    const w = await world()
    await point(w, path.join(w.base, 'nowhere'), '3f2a9c1e-6b7d-4e8f-9a0b-1c2d3e4f5a6b')
    const result = await findBrain({ locator: w.locator, scanRoots: [w.base] })
    expect(result.status).toBe('unavailable')
  })

  it('an iCloud placeholder marker is unavailable', async () => {
    const w = await world()
    const dir = path.join(w.base, 'Cloud')
    await fsp.mkdir(path.join(dir, '.brain'), { recursive: true })
    await fsp.writeFile(path.join(dir, '.brain', 'brain.json.icloud'), '')
    const result = await findBrain({ settingsPath: dir, locator: w.locator, scanRoots: [] })
    expect(result).toMatchObject({ status: 'unavailable' })
  })

  it('a read-only folder opens read-only', async () => {
    const w = await world()
    const brain = await mk(w, 'A')
    const fs: BrainFs = { ...nodeBrainFs, isWritable: () => Promise.resolve(false) }
    const result = await findBrain({
      settingsPath: brain.root,
      locator: w.locator,
      scanRoots: [],
      fs,
    })
    expect(result.status === 'found' && result.brain).toMatchObject({
      readOnly: true,
      readOnlyReason: 'folder-read-only',
    })
  })

  it('a newer minWriterVersion opens read-only', async () => {
    const w = await world()
    const brain = await mk(w, 'A')
    await writeMarker(brain.root, { ...brain.marker, minWriterVersion: 2 })
    const result = await findBrain({ settingsPath: brain.root, locator: w.locator, scanRoots: [] })
    expect(result.status === 'found' && result.brain).toMatchObject({
      readOnly: true,
      readOnlyReason: 'newer-min-writer-version',
    })
  })

  it('a writer that is new enough opens writable', async () => {
    const w = await world()
    const brain = await mk(w, 'A')
    await writeMarker(brain.root, { ...brain.marker, minWriterVersion: 2 })
    const result = await findBrain({
      settingsPath: brain.root,
      locator: w.locator,
      scanRoots: [],
      writerVersion: 2,
    })
    expect(result.status === 'found' && result.brain.readOnly).toBe(false)
  })
})
