import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { createBrain } from '@sirus/memory'
import { createBrainSource } from './brain-source.js'
import { tempDir } from './testing/harness.js'

async function brainAt(): Promise<string> {
  const base = tempDir('source')
  const { brain } = await createBrain(join(base, 'Brain'), { locatorFile: join(base, 'loc.json') })
  return brain.root
}

describe('the brain source', () => {
  it('finds nothing without a path, for a folder that is not a brain, or when reading fails', async () => {
    expect(
      await createBrainSource({ readPath: () => Promise.resolve(undefined) })(),
    ).toBeUndefined()
    expect(await createBrainSource({ readPath: () => Promise.resolve('  ') })()).toBeUndefined()
    const plain = tempDir('plain')
    mkdirSync(join(plain, 'x'))
    expect(await createBrainSource({ readPath: () => Promise.resolve(plain) })()).toBeUndefined()
    expect(
      await createBrainSource({ readPath: () => Promise.reject(new Error('x')) })(),
    ).toBeUndefined()
  })

  it('opens the chosen brain, keeps it, and follows a change of path', async () => {
    const first = await brainAt()
    const second = await brainAt()
    let path: string | undefined
    const source = createBrainSource({ readPath: () => Promise.resolve(path) })
    expect(await source()).toBeUndefined()
    path = first
    const opened = await source()
    expect(opened?.brain.root).toBe(first)
    expect(await source()).toBe(opened)
    path = second
    expect((await source())?.brain.root).toBe(second)
    path = undefined
    expect(await source()).toBeUndefined()
  })
})
