import { MANIFEST_URL } from './chrome-manifest.js'
import type { InstallDeps } from './installer.js'
import { buildZip } from './test-zip.js'

export const ZIP_URL =
  'https://storage.googleapis.com/chrome-for-testing-public/131.0.1.2/mac-arm64/chrome-headless-shell-mac-arm64.zip'

export function manifest(url = ZIP_URL, version = '131.0.1.2'): unknown {
  return {
    channels: {
      Stable: {
        version,
        downloads: { 'chrome-headless-shell': [{ platform: 'mac-arm64', url }] },
      },
    },
  }
}

export function archive(program = 'binary-v1'): Buffer {
  return buildZip([
    { name: 'chrome-headless-shell-mac-arm64/' },
    {
      name: 'chrome-headless-shell-mac-arm64/chrome-headless-shell',
      data: program,
      mode: 0o100644,
    },
  ])
}

export interface Served {
  manifest?: unknown
  manifestStatus?: number
  /** Raw manifest text, sent as is (for size limits). */
  manifestText?: string
  zip?: Buffer
  zipHeaders?: Record<string, string>
  zipStatus?: number
  /** Answer a URL with a redirect to another one. */
  redirects?: Readonly<Record<string, string>>
}

/** A fetch that serves a fake Chrome for Testing: a download list and one small archive. */
export function fakeInstallFetch(
  served: Served = {},
  seen: { url: string; redirect: string | undefined }[] = [],
): InstallDeps['fetch'] {
  return (input, init) => {
    seen.push({ url: input, redirect: init?.redirect })
    const hop = served.redirects?.[input]
    if (hop !== undefined) {
      return Promise.resolve(new Response(null, { status: 302, headers: { location: hop } }))
    }
    if (input === MANIFEST_URL) {
      return Promise.resolve(
        new Response(served.manifestText ?? JSON.stringify(served.manifest ?? manifest()), {
          status: served.manifestStatus ?? 200,
        }),
      )
    }
    const zip = served.zip ?? archive()
    return Promise.resolve(
      new Response(new Uint8Array(zip), {
        status: served.zipStatus ?? 200,
        headers: { 'content-length': String(zip.length), ...served.zipHeaders },
      }),
    )
  }
}
