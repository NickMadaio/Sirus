import { z } from 'zod'
import { SirusError } from '@sirus/contracts'

/** Google's official Chrome for Testing: the newest stable version and its download links. */
export const MANIFEST_URL =
  'https://googlechromelabs.github.io/chrome-for-testing/last-known-good-versions-with-downloads.json'

/** The only hosts a manifest or an archive may come from. Both must be HTTPS. */
export const TRUSTED_HOSTS: ReadonlySet<string> = new Set([
  'googlechromelabs.github.io',
  'storage.googleapis.com',
])

const DownloadSchema = z.object({ platform: z.string().min(1), url: z.url() })

export const ManifestSchema = z.object({
  channels: z.object({
    Stable: z.object({
      version: z.string().regex(/^\d+(\.\d+){2,3}$/, 'not a Chrome version'),
      downloads: z.object({ 'chrome-headless-shell': z.array(DownloadSchema).min(1) }),
    }),
  }),
})

export type Manifest = z.infer<typeof ManifestSchema>

/** Chrome for Testing's platform names, from Node's. */
export type ChromePlatform = 'mac-arm64' | 'mac-x64' | 'linux64' | 'win64' | 'win32'

export function chromePlatform(
  platform: NodeJS.Platform,
  arch: string,
): ChromePlatform | undefined {
  if (platform === 'darwin') return arch === 'arm64' ? 'mac-arm64' : 'mac-x64'
  if (platform === 'linux') return arch === 'x64' ? 'linux64' : undefined
  if (platform === 'win32') return arch === 'ia32' ? 'win32' : 'win64'
  return undefined
}

/** The program inside the archive, relative to the version folder. */
export function executablePath(platform: ChromePlatform): string {
  const folder = `chrome-headless-shell-${platform}`
  return platform.startsWith('win')
    ? `${folder}/chrome-headless-shell.exe`
    : `${folder}/chrome-headless-shell`
}

/** True for an https URL on a trusted host, with no credentials. */
export function isTrustedUrl(value: string): boolean {
  try {
    const url = new URL(value)
    return (
      url.protocol === 'https:' &&
      url.username === '' &&
      url.password === '' &&
      TRUSTED_HOSTS.has(url.hostname)
    )
  } catch {
    return false
  }
}

export interface DownloadTarget {
  readonly version: string
  readonly url: string
  readonly platform: ChromePlatform
}

/** Which archive to download for this machine, or why there is none. Throws `unsupported`. */
export function pickDownload(raw: unknown, platform: ChromePlatform): DownloadTarget {
  const parsed = ManifestSchema.safeParse(raw)
  if (!parsed.success) {
    throw new SirusError('tool_failed', 'The browser download list was not in the expected form.')
  }
  const { version, downloads } = parsed.data.channels.Stable
  const entry = downloads['chrome-headless-shell'].find((item) => item.platform === platform)
  if (entry === undefined) {
    throw new SirusError('unsupported', `No browser is published for ${platform}.`)
  }
  if (!isTrustedUrl(entry.url)) {
    throw new SirusError('policy_denied', 'The browser download is not on a trusted host.')
  }
  return { version, url: entry.url, platform }
}
