import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { FetchFn } from '@sirus/web'
import { installUv, type InstallDeps, type InstallProgress } from './installer.js'
import { resolveManagedUv } from './managed-uv.js'
import { createSearchToolsManager } from './manager.js'
import { uvVersionDir } from './paths.js'
import { UV_VERSION, isTrustedDownload, uvDownloadUrl, uvTargetFor, type UvTarget } from './pins.js'
import { readInstallRecordSync } from './record.js'
import { buildTarGz } from './test-tar.js'

let dir: string
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'sirus-uv-'))
})
afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

const archive = buildTarGz([
  { name: 'uv-test/', type: '5' },
  { name: 'uv-test/uv', data: '#!/bin/sh\necho uv', mode: 0o755 },
])
const sha = (bytes: Buffer): string => createHash('sha256').update(bytes).digest('hex')
const target: UvTarget = {
  id: 'test',
  asset: 'uv-test.tar.gz',
  format: 'tar.gz',
  sha256: sha(archive),
  executable: 'uv-test/uv',
}

function serving(bytes: Buffer, finalUrl = '', status = 200): { fetch: FetchFn; urls: string[] } {
  const urls: string[] = []
  const fetch: FetchFn = (url) => {
    urls.push(url)
    const response = new Response(bytes, {
      status,
      headers: { 'content-length': String(bytes.length) },
    })
    if (finalUrl !== '') Object.defineProperty(response, 'url', { value: finalUrl })
    return Promise.resolve(response)
  }
  return { fetch, urls }
}

const deps = (fetch: FetchFn, extra: Partial<InstallDeps> = {}): InstallDeps => ({
  dataDir: dir,
  platform: 'darwin',
  arch: 'arm64',
  fetch,
  now: () => 42,
  unzip: () => Promise.reject(new Error('no zip here')),
  target,
  ...extra,
})

describe('the pinned release', () => {
  it('has a digest for macOS (both chips) and Windows, and none for Linux', () => {
    expect(uvTargetFor('darwin', 'arm64')?.sha256).toMatch(/^[0-9a-f]{64}$/)
    expect(uvTargetFor('darwin', 'x64')?.asset).toBe('uv-x86_64-apple-darwin.tar.gz')
    expect(uvTargetFor('win32', 'x64')).toMatchObject({ format: 'zip', executable: 'uv.exe' })
    expect(uvTargetFor('linux', 'x64')).toBeUndefined()
    const mac = uvTargetFor('darwin', 'arm64')
    expect(mac && uvDownloadUrl(mac)).toBe(
      `https://github.com/astral-sh/uv/releases/download/${UV_VERSION}/uv-aarch64-apple-darwin.tar.gz`,
    )
  })

  it('trusts GitHub hosts over HTTPS only', () => {
    expect(isTrustedDownload('https://github.com/a')).toBe(true)
    expect(isTrustedDownload('https://objects.githubusercontent.com/x')).toBe(true)
    expect(isTrustedDownload('http://github.com/a')).toBe(false)
    expect(isTrustedDownload('https://evil.test/a')).toBe(false)
    expect(isTrustedDownload('nope')).toBe(false)
  })
})

describe('installUv', () => {
  it('downloads, verifies, unpacks, records and finds the program', async () => {
    const { fetch, urls } = serving(archive)
    const seen: InstallProgress[] = []
    const record = await installUv(deps(fetch), { onProgress: (p) => seen.push(p) })
    expect(urls).toEqual([uvDownloadUrl(target)])
    expect(record).toMatchObject({
      version: UV_VERSION,
      archiveSha256: target.sha256,
      installedAt: 42,
    })
    expect(seen.map((p) => p.phase)).toEqual(
      expect.arrayContaining(['download', 'verify', 'extract']),
    )
    expect(existsSync(join(uvVersionDir(dir, UV_VERSION), 'uv-test/uv'))).toBe(true)
    expect(readInstallRecordSync(dir)).toEqual(record)
    expect((await readdir(join(dir, 'tools', 'uv'))).sort()).toEqual([UV_VERSION, 'install.json'])
    const uv = resolveManagedUv(dir, { PATH: '/usr/bin' })
    expect(uv?.command).toBe(join(uvVersionDir(dir, UV_VERSION), 'uv-test/uv'))
    expect(uv?.env).toMatchObject({
      PATH: '/usr/bin',
      UV_CACHE_DIR: join(dir, 'tools', 'cache'),
      UV_PYTHON_INSTALL_DIR: join(dir, 'tools', 'python'),
      UV_NO_CONFIG: '1',
    })
  })

  it('throws away a download whose checksum is not the pinned one', async () => {
    const { fetch } = serving(archive)
    const other: UvTarget = { ...target, sha256: 'a'.repeat(64) }
    await expect(installUv(deps(fetch, { target: other }))).rejects.toMatchObject({
      code: 'policy_denied',
    })
    expect(readInstallRecordSync(dir)).toBeUndefined()
    expect(existsSync(uvVersionDir(dir, UV_VERSION))).toBe(false)
    expect(await readdir(join(dir, 'tools', 'uv'))).toEqual([])
  })

  it('refuses a download sent to an untrusted address, and HTTP errors', async () => {
    await expect(
      installUv(deps(serving(archive, 'https://evil.test/uv.tar.gz').fetch)),
    ).rejects.toThrow(/not trusted/)
    await expect(installUv(deps(serving(Buffer.alloc(0), '', 404).fetch))).rejects.toThrow(
      /status 404/,
    )
  })

  it('fails clearly when the archive lacks uv, on an unsupported machine, and for Windows zips', async () => {
    const empty = buildTarGz([{ name: 'other', data: 'x' }])
    const missing: UvTarget = { ...target, sha256: sha(empty) }
    await expect(installUv(deps(serving(empty).fetch, { target: missing }))).rejects.toThrow(
      /did not contain uv/,
    )
    await expect(
      installUv({
        dataDir: dir,
        platform: 'linux',
        arch: 'x64',
        fetch: serving(archive).fetch,
        now: () => 1,
        unzip: () => Promise.resolve(undefined),
      }),
    ).rejects.toMatchObject({
      code: 'unsupported',
    })
    const zipTarget: UvTarget = { ...target, format: 'zip', executable: 'uv.exe' }
    const unzipped: string[] = []
    const unzip: InstallDeps['unzip'] = async (_archive, to) => {
      unzipped.push(to)
      await mkdir(to, { recursive: true })
      await writeFile(join(to, 'uv.exe'), 'exe')
    }
    await installUv(
      deps(serving(archive).fetch, { target: zipTarget, platform: 'win32', arch: 'x64', unzip }),
    )
    expect(unzipped).toHaveLength(1)
  })

  it('finds no managed uv before an install', () => {
    expect(resolveManagedUv(dir, {})).toBeUndefined()
  })
})

describe('the search tools manager', () => {
  const manager = (fetch: FetchFn) => createSearchToolsManager(deps(fetch))

  it('starts missing, installs in the background, reports progress and is ready', async () => {
    const m = manager(serving(archive).fetch)
    const states: string[] = []
    m.subscribe((s) => states.push(s.status))
    expect(m.state()).toEqual({ status: 'missing' })
    expect(m.beginInstall().status).toBe('downloading')
    expect(m.beginInstall().status).toBe('downloading')
    await m.settled()
    expect(m.state()).toEqual({ status: 'ready', version: UV_VERSION })
    expect(states[0]).toBe('downloading')
    expect(m.beginInstall().status).toBe('ready')
    // A new manager sees the finished install on disk.
    expect(manager(serving(archive).fetch).state().status).toBe('ready')
  })

  it('reports a failed download in plain words and can try again', async () => {
    const m = manager(serving(Buffer.alloc(0), '', 503).fetch)
    m.beginInstall()
    await m.settled()
    expect(m.state()).toMatchObject({
      status: 'error',
      error: expect.stringMatching(/status 503/) as string,
    })
    m.beginInstall()
    await m.settled()
    expect(m.state().status).toBe('error')
  })

  it('removes the whole tools folder, and a stopped download ends as missing', async () => {
    const m = manager(serving(archive).fetch)
    m.beginInstall()
    await m.settled()
    await mkdir(join(dir, 'tools', 'cache'), { recursive: true })
    await m.remove()
    expect(existsSync(join(dir, 'tools'))).toBe(false)
    expect(m.state()).toEqual({ status: 'missing' })
    const slow: FetchFn = (_url, init) =>
      new Promise((_resolve, reject) => {
        if (init?.signal?.aborted === true) reject(new Error('aborted'))
        init?.signal?.addEventListener('abort', () => {
          reject(new Error('aborted'))
        })
      })
    const stopped = manager(slow)
    stopped.beginInstall()
    await stopped.close()
    expect(stopped.state()).toEqual({ status: 'missing' })
  })
})
