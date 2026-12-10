import { chmod, mkdir, readdir, rename, rm, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { SirusError } from '@sirus/contracts'
import type { FetchFn } from '@sirus/web'
import { downloadFile } from './download.js'
import { uvRoot, uvVersionDir } from './paths.js'
import { UV_VERSION, uvDownloadUrl, uvTargetFor, type UvTarget } from './pins.js'
import { writeInstallRecord, type InstallRecord } from './record.js'
import { extractTarGz } from './tar.js'

export type InstallPhase = 'download' | 'verify' | 'extract'

export interface InstallProgress {
  readonly phase: InstallPhase
  readonly receivedBytes: number
  readonly totalBytes?: number
}

export interface Extractors {
  tarGz(archive: string, destination: string): Promise<unknown>
  zip(archive: string, destination: string): Promise<unknown>
}

export interface InstallDeps {
  readonly dataDir: string
  readonly platform: NodeJS.Platform
  readonly arch: string
  readonly fetch: FetchFn
  readonly now: () => number
  /** The browser package's path-safe zip reader (the Windows build is a zip). */
  readonly unzip: Extractors['zip']
  readonly untar?: Extractors['tarGz']
  /** Replace the pinned build for this machine (tests serve their own small archive). */
  readonly target?: UvTarget
}

export interface InstallOptions {
  readonly signal?: AbortSignal | undefined
  readonly onProgress?: ((progress: InstallProgress) => void) | undefined
}

/** Remove version folders other than `keep` (and abandoned work folders). */
async function removeOldVersions(dataDir: string, keep: string): Promise<void> {
  const entries = await readdir(uvRoot(dataDir), { withFileTypes: true })
  const old = entries.filter((e) => e.isDirectory() && e.name !== keep)
  await Promise.all(
    old.map((e) => rm(join(uvRoot(dataDir), e.name), { recursive: true, force: true })),
  )
}

/**
 * Download the pinned uv release for this machine and unpack it into
 * `<dataDir>/tools/uv/<version>/`. The archive must hash to the SHA-256 pinned in source, and
 * is unpacked by a path-safe extractor into a scratch folder first, so a failed install never
 * leaves a half-written version behind. It runs none of uv's installer scripts and does not
 * touch PATH. Nothing here runs uv.
 */
export async function installUv(
  deps: InstallDeps,
  options: InstallOptions = {},
): Promise<InstallRecord> {
  const target = deps.target ?? uvTargetFor(deps.platform, deps.arch)
  if (target === undefined) {
    throw new SirusError(
      'unsupported',
      `Local search tools are not available for ${deps.platform} ${deps.arch} yet.`,
    )
  }
  const report = (phase: InstallPhase, receivedBytes: number, totalBytes?: number): void => {
    options.onProgress?.({
      phase,
      receivedBytes,
      ...(totalBytes === undefined ? {} : { totalBytes }),
    })
  }
  const scratch = join(uvRoot(deps.dataDir), `.work-${UV_VERSION}`)
  await rm(scratch, { recursive: true, force: true })
  await mkdir(scratch, { recursive: true, mode: 0o700 })
  try {
    const archive = join(scratch, target.asset)
    const downloaded = await downloadFile(deps.fetch, uvDownloadUrl(target), archive, {
      signal: options.signal,
      onBytes: (received, total) => {
        report('download', received, total)
      },
    })
    report('verify', downloaded.bytes, downloaded.bytes)
    if (downloaded.sha256 !== target.sha256) {
      throw new SirusError(
        'policy_denied',
        'The download does not match the checksum SIRUS expects, so it was thrown away.',
      )
    }
    report('extract', 0)
    const unpacked = join(scratch, 'unpacked')
    const untar = deps.untar ?? extractTarGz
    await (target.format === 'zip' ? deps.unzip : untar)(archive, unpacked)
    const program = join(unpacked, target.executable)
    await stat(program).catch(() => {
      throw new SirusError('tool_failed', 'The download did not contain uv.')
    })
    if (deps.platform !== 'win32') await chmod(program, 0o755)
    const finalDir = uvVersionDir(deps.dataDir, UV_VERSION)
    await rm(finalDir, { recursive: true, force: true })
    await rename(unpacked, finalDir)
    const record: InstallRecord = {
      version: UV_VERSION,
      target: target.id,
      executable: target.executable,
      archiveSha256: downloaded.sha256,
      installedAt: deps.now(),
    }
    await writeInstallRecord(deps.dataDir, record)
    await removeOldVersions(deps.dataDir, UV_VERSION)
    return record
  } finally {
    await rm(scratch, { recursive: true, force: true })
  }
}
