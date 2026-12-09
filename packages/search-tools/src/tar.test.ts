import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { cleanTarName, extractTarGz } from './tar.js'
import { buildTarGz, type TarEntry } from './test-tar.js'

let dir: string
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'sirus-tar-'))
})
afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

async function unpack(entries: readonly TarEntry[]) {
  const archive = join(dir, 'a.tar.gz')
  await writeFile(archive, buildTarGz(entries))
  return extractTarGz(archive, join(dir, 'out'))
}

describe('extractTarGz', () => {
  it('unpacks folders and files, keeps the owner execute bit, and skips links', async () => {
    const big = 'x'.repeat(1300)
    const result = await unpack([
      { name: 'uv-x/', type: '5' },
      { name: 'uv-x/uv', data: '#!bin', mode: 0o755 },
      { name: 'uv-x/notes.txt', data: big, mode: 0o644 },
      { name: 'uv-x/link', type: '2' },
      { name: 'pax', type: 'x', data: '30 mtime=1\n' },
    ])
    expect(result).toEqual({ files: 2, skippedLinks: 1 })
    expect(await readFile(join(dir, 'out/uv-x/notes.txt'), 'utf8')).toBe(big)
    expect(((await stat(join(dir, 'out/uv-x/uv'))).mode & 0o100) !== 0).toBe(true)
    expect(((await stat(join(dir, 'out/uv-x/notes.txt'))).mode & 0o111) === 0).toBe(true)
  })

  it('refuses absolute paths, parent paths and device entries', async () => {
    await expect(unpack([{ name: '/etc/x', data: 'a' }])).rejects.toThrow(/absolute/)
    await expect(unpack([{ name: 'a/../../x', data: 'a' }])).rejects.toThrow(/leaves the folder/)
    await expect(unpack([{ name: 'dev', type: '3' }])).rejects.toThrow(/unsupported entry/)
  })

  it('refuses a damaged header and a truncated archive', async () => {
    const archive = join(dir, 'bad.tar.gz')
    const { gzipSync } = await import('node:zlib')
    await writeFile(archive, gzipSync(Buffer.alloc(512, 7)))
    await expect(extractTarGz(archive, join(dir, 'o1'))).rejects.toThrow(/damaged/)
    const whole = buildTarGz([{ name: 'f', data: 'y'.repeat(2000) }])
    const { gunzipSync } = await import('node:zlib')
    await writeFile(archive, gzipSync(gunzipSync(whole).subarray(0, 700)))
    await expect(extractTarGz(archive, join(dir, 'o2'))).rejects.toThrow(/middle of a file/)
  })

  it('cleans names', () => {
    expect(cleanTarName('a\\b/c')).toBe('a/b/c')
    expect(() => cleanTarName('C:/x')).toThrow(/absolute/)
    expect(() => cleanTarName('a\0b')).toThrow(/null/)
  })
})
