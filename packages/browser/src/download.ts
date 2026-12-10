import { createHash } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { SirusError } from '@sirus/contracts'
import type { FetchFn } from '@sirus/web'
import { trustedFetch } from './trusted-fetch.js'

/** The archive is about 100 MB; anything past this is not it. */
export const MAX_ARCHIVE_BYTES = 600 * 1024 * 1024

export interface Downloaded {
  readonly bytes: number
  readonly sha256: string
}

export interface DownloadOptions {
  readonly signal?: AbortSignal | undefined
  readonly maxBytes?: number | undefined
  readonly onBytes?: ((received: number, total: number | undefined) => void) | undefined
}

/** Counts and hashes what passes, and fails once it is past `limit`. */
function measuring(
  limit: number,
  hash: ReturnType<typeof createHash>,
  report: (received: number) => void,
): Transform {
  let received = 0
  return new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      received += chunk.length
      if (received > limit) {
        callback(new SirusError('tool_failed', 'The browser download is larger than expected.'))
        return
      }
      hash.update(chunk)
      report(received)
      callback(null, chunk)
    },
  })
}

function expectedLength(response: Response): number | undefined {
  const header = response.headers.get('content-length')
  const parsed = header === null ? Number.NaN : Number(header)
  return Number.isInteger(parsed) && parsed > 0 ? parsed : undefined
}

/**
 * Download one archive from Chrome for Testing's bucket to `destination`, hashing it as it
 * arrives. Every redirect is checked; the size announced by the server must match what arrives.
 */
export async function downloadFile(
  fetch: FetchFn,
  url: string,
  destination: string,
  options: DownloadOptions = {},
): Promise<Downloaded> {
  const response = await trustedFetch(fetch, url, 'archive', options.signal)
  if (!response.ok || response.body === null) {
    throw new SirusError('tool_failed', `The browser download failed (status ${response.status}).`)
  }
  const total = expectedLength(response)
  const limit = options.maxBytes ?? MAX_ARCHIVE_BYTES
  if (total !== undefined && total > limit) {
    throw new SirusError('tool_failed', 'The browser download is larger than expected.')
  }
  const hash = createHash('sha256')
  let bytes = 0
  const meter = measuring(limit, hash, (received) => {
    bytes = received
    options.onBytes?.(received, total)
  })
  const source = Readable.fromWeb(response.body)
  await pipeline(source, meter, createWriteStream(destination, { mode: 0o600 }))
  if (total !== undefined && bytes !== total) {
    throw new SirusError('tool_failed', 'The browser download stopped early. Try again.')
  }
  return { bytes, sha256: hash.digest('hex') }
}
