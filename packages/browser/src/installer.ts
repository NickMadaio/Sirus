import { chmod, mkdir, readdir, rename, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { SirusError } from '@sirus/contracts'
import type { FetchFn } from '@sirus/web'
import {
  MANIFEST_URL,
  chromePlatform,
  executablePath,
  isTrustedUrl,
  pickDownload,
} from './chrome-manifest.js'
import { downloadFile } from './download.js'
import {
  checkPin,
  hashFile,
  recordPin,
  writeInstallRecord,
  type InstallRecord,
} from './install-record.js'
import { browserRoot, versionDir } from './paths.js'
import { extractZip } from './zip.js'

export type InstallPhase = 'manifest' | 'download' | 'extract' | 'verify'

export interface InstallProgress {
  readonly phase: InstallPhase
  readonly receivedBytes: number
  readonly totalBytes?: number
}

export interface InstallDeps {
  readonly dataDir: string
  readonly platform: NodeJS.Platform
  readonly arch: string
  readonly fetch: FetchFn
  readonly now: () => number
}

export interface InstallOptions {
  readonly signal?: AbortSignal | undefined
  readonly onProgress?: ((progress: InstallProgress) => void) | undefined
}

const MANIFEST_MAX_CHARS = 1_000_000

async function readManifest(deps: InstallDeps, signal: AbortSignal | undefined): Promise<unknown> {
  if (!isTrustedUrl(MANIFEST_URL)) throw new SirusError('policy_denied', 'Untrusted manifest.')
  const response = await deps.fetch(MANIFEST_URL, signal === undefined ? {} : { signal })
  if (!response.ok) {
    throw new SirusError('tool_failed', `The browser list could not be read (${response.status}).`)
  }
  const text = await response.text()
  if (text.length > MANIFEST_MAX_CHARS) {
    throw new SirusError('tool_failed', 'The browser list was larger than expected.')
  }
  try {
    return JSON.parse(text) as unknown
  } catch {
    throw new SirusError('tool_failed', 'The browser list was not valid JSON.')
  }
}

/** Remove version folders other than `keep` (not the profile, not hidden work folders). */
async function removeOldVersions(dataDir: string, keep: string): Promise<void> {
  const entries = await readdir(browserRoot(dataDir), { withFileTypes: true })
  const old = entries.filter(
    (e) => e.isDirectory() && /^\d+(\.\d+)+$/.test(e.name) && e.name !== keep,
  )
  await Promise.all(
    old.map((e) => rm(join(browserRoot(dataDir), e.name), { recursive: true, force: true })),
  )
}

/**
 * Download SIRUS's own Chromium (Chrome for Testing's `chrome-headless-shell`), verify it, and
 * unpack it into `<dataDir>/browser/<version>/`.
 *
 * Verification: HTTPS to Google's two official hosts only; the size the server announces must
 * match what arrives; the archive's SHA-256 is recorded the first time a version is downloaded
 * and must match on any later download (trust on first use, since Chrome for Testing publishes
 * no checksums); the unpacked program's SHA-256 is recorded and re-checked before every launch.
 * The archive is unpacked by a path-safe extractor into a scratch folder first, so a failed
 * install never leaves a half-written version behind. Nothing here runs the browser.
 */
export async function installBrowser(
  deps: InstallDeps,
  options: InstallOptions = {},
): Promise<InstallRecord> {
  const { dataDir, signal } = { dataDir: deps.dataDir, signal: options.signal }
  const report = (phase: InstallPhase, receivedBytes: number, totalBytes?: number): void => {
    options.onProgress?.({
      phase,
      receivedBytes,
      ...(totalBytes === undefined ? {} : { totalBytes }),
    })
  }
  const platform = chromePlatform(deps.platform, deps.arch)
  if (platform === undefined) {
    throw new SirusError('unsupported', `The browser is not available for ${deps.platform} yet.`)
  }
  report('manifest', 0)
  const target = pickDownload(await readManifest(deps, signal), platform)
  const root = browserRoot(dataDir)
  const scratch = join(root, `.work-${target.version}`)
  await rm(scratch, { recursive: true, force: true })
  await mkdir(scratch, { recursive: true, mode: 0o700 })
  try {
    const archive = join(scratch, 'browser.zip')
    const downloaded = await downloadFile(deps.fetch, target.url, archive, {
      signal,
      onBytes: (received, total) => {
        report('download', received, total)
      },
    })
    report('verify', downloaded.bytes, downloaded.bytes)
    const pin = await checkPin(dataDir, target.version, platform, downloaded.sha256)
    if (!pin.ok) {
      throw new SirusError(
        'policy_denied',
        'The browser download does not match the copy SIRUS saw before, so it was thrown away.',
      )
    }
    report('extract', 0)
    const unpacked = join(scratch, 'unpacked')
    await extractZip(archive, unpacked)
    const relative = executablePath(platform)
    const program = join(unpacked, relative)
    const executableSha256 = await hashFile(program).catch(() => {
      throw new SirusError('tool_failed', 'The browser download did not contain the browser.')
    })
    if (!platform.startsWith('win')) await chmod(program, 0o755)
    const finalDir = versionDir(dataDir, target.version)
    await rm(finalDir, { recursive: true, force: true })
    await rename(unpacked, finalDir)
    await recordPin(dataDir, target.version, platform, downloaded.sha256)
    const record: InstallRecord = {
      version: target.version,
      platform,
      executable: relative,
      executableSha256,
      archiveSha256: downloaded.sha256,
      archiveBytes: downloaded.bytes,
      installedAt: deps.now(),
    }
    await writeInstallRecord(dataDir, record)
    await removeOldVersions(dataDir, target.version)
    return record
  } finally {
    await rm(scratch, { recursive: true, force: true })
  }
}
