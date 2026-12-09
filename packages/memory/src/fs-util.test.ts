import { promises as fsp } from 'node:fs'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { atomicWriteFile } from './fs-util.js'
import { cleanupTemp, tempDir } from './test-helpers.js'

afterEach(cleanupTemp)

describe('atomicWriteFile', () => {
  it('creates and overwrites, leaving no temp files', async () => {
    const dir = await tempDir()
    const file = path.join(dir, 'a', 'n.md')
    await atomicWriteFile(file, 'one')
    await atomicWriteFile(file, 'two')
    expect(await fsp.readFile(file, 'utf8')).toBe('two')
    expect(await fsp.readdir(path.dirname(file))).toEqual(['n.md'])
  })

  it('keeps the file mode of the file it replaces', async () => {
    const dir = await tempDir()
    const file = path.join(dir, 'n.md')
    await fsp.writeFile(file, 'old')
    await fsp.chmod(file, 0o640)
    await atomicWriteFile(file, 'new')
    expect((await fsp.stat(file)).mode & 0o777).toBe(0o640)
    const secret = path.join(dir, 's.md')
    await fsp.writeFile(secret, 'old')
    await fsp.chmod(secret, 0o600)
    await atomicWriteFile(secret, 'new')
    expect((await fsp.stat(secret)).mode & 0o777).toBe(0o600)
  })

  it('exclusive mode creates a new file', async () => {
    const dir = await tempDir()
    const file = path.join(dir, 'new.md')
    await atomicWriteFile(file, 'fresh', { exclusive: true })
    expect(await fsp.readFile(file, 'utf8')).toBe('fresh')
    expect(await fsp.readdir(dir)).toEqual(['new.md'])
  })

  it('exclusive mode never replaces a file created in the meantime', async () => {
    const dir = await tempDir()
    const file = path.join(dir, 'n.md')
    await fsp.writeFile(file, "someone else's note")
    await expect(atomicWriteFile(file, 'mine', { exclusive: true })).rejects.toMatchObject({
      code: 'EEXIST',
    })
    expect(await fsp.readFile(file, 'utf8')).toBe("someone else's note")
    expect(await fsp.readdir(dir)).toEqual(['n.md'])
  })
})
