import { mkdtemp, readFile, rm, stat, writeFile, readdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { cleanEntryName, extractZip } from './zip.js'
import { buildZip, type TestZipEntry } from './test-zip.js'

let dir: string
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'sirus-zip-'))
})
afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

async function unpack(entries: readonly TestZipEntry[]): Promise<ReturnType<typeof extractZip>> {
  const archive = join(dir, 'a.zip')
  await writeFile(archive, buildZip(entries))
  return extractZip(archive, join(dir, 'out'))
}

describe('cleanEntryName', () => {
  it.each(['/etc/passwd', '../x', 'a/../../x', 'C:/x', 'a\\..\\x', 'a\0b'])(
    'refuses %j',
    (name) => {
      expect(() => cleanEntryName(name)).toThrow(/refused/)
    },
  )
  it('keeps a normal path', () => {
    expect(cleanEntryName('a/b/c.txt')).toBe('a/b/c.txt')
  })
})

describe('extractZip', () => {
  it('writes deflated, stored and empty files and directories', async () => {
    const result = await unpack([
      { name: 'top/' },
      { name: 'top/a.txt', data: 'hello hello hello hello' },
      { name: 'top/b.txt', data: 'plain', stored: true },
      { name: 'top/empty.txt' },
    ])
    expect(result).toEqual({ files: 3, skippedLinks: 0 })
    expect(await readFile(join(dir, 'out/top/a.txt'), 'utf8')).toBe('hello hello hello hello')
    expect(await readFile(join(dir, 'out/top/b.txt'), 'utf8')).toBe('plain')
    expect(await readdir(join(dir, 'out/top'))).toHaveLength(3)
  })

  it('keeps execute bits but never setuid, and skips symbolic links', async () => {
    const result = await unpack([
      { name: 'bin/run', data: '#!/bin/sh', mode: 0o104755 },
      { name: 'link', data: 'bin/run', mode: 0o120777 },
    ])
    expect(result.skippedLinks).toBe(1)
    const mode = (await stat(join(dir, 'out/bin/run'))).mode & 0o7777
    expect(mode & 0o100).toBe(0o100)
    expect(mode & 0o4000).toBe(0)
    await expect(stat(join(dir, 'out/link'))).rejects.toThrow()
  })

  it('refuses entries that leave the folder', async () => {
    await expect(unpack([{ name: '../evil.txt', data: 'x' }])).rejects.toThrow(/leaves the folder/)
    await expect(unpack([{ name: '/abs.txt', data: 'x' }])).rejects.toThrow(/absolute/)
  })

  it('refuses a file that is bigger or smaller than its header says', async () => {
    await expect(unpack([{ name: 'a', data: 'abcdef', claimedSize: 3 }])).rejects.toThrow(/larger/)
    await expect(unpack([{ name: 'a', data: 'abc', claimedSize: 9 }])).rejects.toThrow(/smaller/)
  })

  it('refuses something that is not a zip', async () => {
    const archive = join(dir, 'a.zip')
    await writeFile(archive, 'not a zip file at all, not even close')
    await expect(extractZip(archive, join(dir, 'out'))).rejects.toThrow(/not a zip/)
  })

  it('refuses a damaged file list and an archive that claims too much', async () => {
    const archive = join(dir, 'a.zip')
    const good = buildZip([{ name: 'a.txt', data: 'x' }])
    const damaged = Buffer.from(good)
    damaged.writeUInt32LE(0, good.length - 22 + 16) // central directory offset -> start of file
    await writeFile(archive, damaged)
    await expect(extractZip(archive, join(dir, 'out'))).rejects.toThrow(/damaged/)
    const big = buildZip([{ name: 'a.txt', data: 'x', claimedSize: 3 * 1024 * 1024 * 1024 }])
    await writeFile(archive, big)
    await expect(extractZip(archive, join(dir, 'out'))).rejects.toThrow(/too much data/)
  })

  it('refuses encrypted entries and zip64 markers', async () => {
    const archive = join(dir, 'a.zip')
    const encrypted = buildZip([{ name: 'a.txt', data: 'x' }])
    const centralAt = encrypted.length - 22 - (46 + 5)
    encrypted.writeUInt16LE(1, centralAt + 8)
    await writeFile(archive, encrypted)
    await expect(extractZip(archive, join(dir, 'out'))).rejects.toThrow(/encrypted/)
    const zip64 = buildZip([{ name: 'a.txt', data: 'x' }])
    zip64.writeUInt16LE(0xffff, zip64.length - 22 + 10)
    await writeFile(archive, zip64)
    await expect(extractZip(archive, join(dir, 'out'))).rejects.toThrow(/zip64/)
  })
})
