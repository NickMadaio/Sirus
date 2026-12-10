import { mkdtemp, readFile, rm, stat, readdir, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { installBrowser, type InstallDeps, type InstallProgress } from './installer.js'
import { readInstallRecordSync } from './install-record.js'
import { MANIFEST_URL } from './chrome-manifest.js'
import { browserRoot, pinsPath } from './paths.js'
import { buildZip } from './test-zip.js'
import {
  ZIP_URL,
  archive,
  fakeInstallFetch as fakeFetch,
  manifest,
  type Served,
} from './test-install.js'

let dataDir: string
beforeEach(async () => {
  dataDir = await mkdtemp(join(tmpdir(), 'sirus-install-'))
})
afterEach(async () => {
  await rm(dataDir, { recursive: true, force: true })
})

const deps = (served: Served = {}, overrides: Partial<InstallDeps> = {}): InstallDeps => ({
  dataDir,
  platform: 'darwin',
  arch: 'arm64',
  fetch: fakeFetch(served),
  now: () => 1234,
  ...overrides,
})

describe('installBrowser', () => {
  it('downloads, verifies, unpacks, marks executable and records the install', async () => {
    const steps: InstallProgress[] = []
    const record = await installBrowser(deps(), { onProgress: (p) => steps.push(p) })
    expect(record.version).toBe('131.0.1.2')
    expect(record.installedAt).toBe(1234)
    const program = join(dataDir, 'browser/131.0.1.2', record.executable)
    expect(await readFile(program, 'utf8')).toBe('binary-v1')
    expect((await stat(program)).mode & 0o111).not.toBe(0)
    expect(readInstallRecordSync(dataDir)).toEqual(record)
    expect(steps.map((s) => s.phase)).toEqual(
      expect.arrayContaining(['manifest', 'download', 'verify', 'extract']),
    )
    expect(await readdir(browserRoot(dataDir))).not.toContain('.work-131.0.1.2')
  })

  it('refuses a later download of the same version that differs from the first (trust on first use)', async () => {
    await installBrowser(deps())
    await expect(installBrowser(deps({ zip: archive('tampered') }))).rejects.toThrow(
      /does not match the copy/,
    )
    expect(
      await readFile(
        join(dataDir, 'browser/131.0.1.2', readInstallRecordSync(dataDir)?.executable ?? ''),
        'utf8',
      ),
    ).toBe('binary-v1')
  })

  it('replaces older versions after a new one installs', async () => {
    await mkdir(join(dataDir, 'browser/100.0.0.1'), { recursive: true })
    await mkdir(join(dataDir, 'browser/profile'), { recursive: true })
    await installBrowser(deps())
    const left = await readdir(join(dataDir, 'browser'))
    expect(left).toContain('profile')
    expect(left).not.toContain('100.0.0.1')
  })

  it('refuses a manifest that points off the trusted hosts or is not in the expected form', async () => {
    await expect(
      installBrowser(deps({ manifest: manifest('https://evil.example/x.zip') })),
    ).rejects.toThrow(/trusted host/)
    await expect(
      installBrowser(deps({ manifest: manifest('http://storage.googleapis.com/x.zip') })),
    ).rejects.toThrow(/trusted host/)
    await expect(installBrowser(deps({ manifest: { channels: {} } }))).rejects.toThrow(
      /expected form/,
    )
  })

  it('reports download list failures and unsupported machines', async () => {
    await expect(installBrowser(deps({ manifestStatus: 500 }))).rejects.toThrow(/could not be read/)
    await expect(installBrowser(deps({}, { platform: 'freebsd' }))).rejects.toThrow(/not available/)
    await expect(installBrowser(deps({}, { arch: 'x64' }))).rejects.toThrow(
      /No browser is published/,
    )
  })

  it('fails cleanly on a bad archive request, a short body or a missing program', async () => {
    await expect(installBrowser(deps({ zipStatus: 404 }))).rejects.toThrow(/status 404/)
    await expect(
      installBrowser(deps({ zipHeaders: { 'content-length': '99999999' } })),
    ).rejects.toThrow(/stopped early/)
    await expect(
      installBrowser(deps({ zip: buildZip([{ name: 'other.txt', data: 'x' }]) })),
    ).rejects.toThrow(/did not contain the browser/)
    expect(await readdir(browserRoot(dataDir))).toEqual([])
  })

  it('refuses an archive that announces more than the cap', async () => {
    await expect(
      installBrowser(deps({ zipHeaders: { 'content-length': String(700 * 1024 * 1024) } })),
    ).rejects.toThrow(/larger than expected/)
  })

  it('keeps the download pins outside the browser folder', async () => {
    await installBrowser(deps())
    expect(pinsPath(dataDir)).toBe(join(dataDir, 'browser-pins.json'))
    expect(JSON.parse(await readFile(pinsPath(dataDir), 'utf8'))).toHaveProperty([
      '131.0.1.2/mac-arm64',
    ])
    expect(await readdir(browserRoot(dataDir))).not.toContain('pins.json')
  })

  it('takes the archive only from the Chrome for Testing bucket', async () => {
    await expect(
      installBrowser(deps({ manifest: manifest('https://storage.googleapis.com/other/x.zip') })),
    ).rejects.toThrow(/trusted host/)
    await expect(
      installBrowser(
        deps({ manifest: manifest('https://googlechromelabs.github.io/chrome-for-testing/x.zip') }),
      ),
    ).rejects.toThrow(/trusted host/)
  })

  it('follows each redirect by hand and checks every hop', async () => {
    const seen: { url: string; redirect: string | undefined }[] = []
    const moved = `${ZIP_URL}?moved=1`
    const fetch = fakeFetch({ redirects: { [ZIP_URL]: moved } }, seen)
    await installBrowser(deps({}, { fetch }))
    expect(seen.map((s) => s.url)).toEqual([MANIFEST_URL, ZIP_URL, moved])
    expect(seen.every((s) => s.redirect === 'manual')).toBe(true)

    const offsite = fakeFetch({ redirects: { [ZIP_URL]: 'https://evil.example/x.zip' } })
    await expect(installBrowser(deps({}, { fetch: offsite }))).rejects.toThrow(/not trusted/)
    const manifestHop = fakeFetch({ redirects: { [MANIFEST_URL]: 'https://evil.example/m.json' } })
    await expect(installBrowser(deps({}, { fetch: manifestHop }))).rejects.toThrow(/not trusted/)
    const loop = fakeFetch({ redirects: { [ZIP_URL]: ZIP_URL } })
    await expect(installBrowser(deps({}, { fetch: loop }))).rejects.toThrow(/too many/)
    const bare = fakeFetch({ redirects: { [ZIP_URL]: '' } })
    await expect(installBrowser(deps({}, { fetch: bare }))).rejects.toThrow(/not trusted/)
  })

  it('refuses a download list past its size cap without reading it all', async () => {
    const huge = `{"pad":"${'x'.repeat(3 * 1024 * 1024)}"}`
    await expect(installBrowser(deps({ manifestText: huge }))).rejects.toThrow(
      /larger than expected/,
    )
    await expect(installBrowser(deps({ manifestText: '{not json' }))).rejects.toThrow(
      /not valid JSON/,
    )
  })
})
