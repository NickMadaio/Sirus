/**
 * The uv release SIRUS downloads, pinned in source. The digests are the SHA-256 values GitHub
 * publishes beside each archive (`<archive>.sha256` on the 0.13.13 release page of astral-sh/uv),
 * copied here so a changed or swapped download is refused no matter where it came from. To move
 * to a newer uv, change `UV_VERSION` and every digest together.
 */
export const UV_VERSION = '0.13.13'

export const UV_RELEASE_BASE = `https://github.com/astral-sh/uv/releases/download/${UV_VERSION}`

export interface UvTarget {
  readonly id: string
  readonly asset: string
  readonly format: 'tar.gz' | 'zip'
  readonly sha256: string
  /** The program inside the unpacked archive. */
  readonly executable: string
}

const TARGETS: Readonly<Record<string, UvTarget>> = {
  'darwin-arm64': {
    id: 'aarch64-apple-darwin',
    asset: 'uv-aarch64-apple-darwin.tar.gz',
    format: 'tar.gz',
    sha256: '9e859ab62a9ad9a37ad8f33bb6982fd1529f1d6cd166355b77eb30fec703a5e5',
    executable: 'uv-aarch64-apple-darwin/uv',
  },
  'darwin-x64': {
    id: 'x86_64-apple-darwin',
    asset: 'uv-x86_64-apple-darwin.tar.gz',
    format: 'tar.gz',
    sha256: '3d03adbdd9f943190a6cc21042396d084f5389a2f2fdeea947616ed8f39d90f5',
    executable: 'uv-x86_64-apple-darwin/uv',
  },
  'win32-x64': {
    id: 'x86_64-pc-windows-msvc',
    asset: 'uv-x86_64-pc-windows-msvc.zip',
    format: 'zip',
    sha256: 'b656d0fee47bfac6d2656743c74131b248aaadcfa7359fa0b0c05b07d8ed576a',
    executable: 'uv.exe',
  },
}

/** The uv build for this machine, or undefined where SIRUS does not ship one (Linux, Windows on ARM). */
export function uvTargetFor(platform: NodeJS.Platform, arch: string): UvTarget | undefined {
  return TARGETS[`${platform}-${arch}`]
}

export const uvDownloadUrl = (target: UvTarget): string => `${UV_RELEASE_BASE}/${target.asset}`

/** Only these hosts may serve the archive (GitHub, and the hosts its release links redirect to). */
const TRUSTED_HOSTS = new Set([
  'github.com',
  'objects.githubusercontent.com',
  'release-assets.githubusercontent.com',
])

export function isTrustedDownload(url: string): boolean {
  try {
    const parsed = new URL(url)
    return parsed.protocol === 'https:' && TRUSTED_HOSTS.has(parsed.hostname)
  } catch {
    return false
  }
}
