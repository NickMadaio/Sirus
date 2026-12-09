import { createHash } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { SirusError } from '@sirus/contracts'
import type { FetchFn } from '@sirus/web'
import { isTrustedDownload } from './pins.js'

/** The uv archives are about 15 to 18 MB; anything past this is not one. */
export const MAX_ARCHIVE_BYTES = 120 * 1024 * 1024

export interface DownloadOptions {
  readonly signal?: AbortSignal | undefined
  readonly onBytes?: ((received: number, total: number | undefined) => void) | undefined
}

export interface Downloaded {
  readonly bytes: number
  readonly sha256: string
}

function measuring(hash: ReturnType<typeof createHash>, report: (n: number) => void): Transform {
  let received = 0
  return new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      received += chunk.length
      if (received > MAX_ARCHIVE_BYTES) {
        callback(new SirusError('tool_failed', 'The download is larger than expected.'))
        return
      }
      hash.update(chunk)
      report(received)
      callback(null, chunk)
    },
  })
}

/** Download one file from a trusted HTTPS host to `destination`, hashing it as it arrives. */
export async function downloadFile(
  fetch: FetchFn,
  url: string,
  destination: string,
  options: DownloadOptions = {},
): Promise<Downloaded> {
  if (!isTrustedDownload(url))
    throw new SirusError('policy_denied', 'That download is not allowed.')
  const response = await fetch(url, options.signal === undefined ? {} : { signal: options.signal })
  if (!response.ok || response.body === null) {
    throw new SirusError('tool_failed', `The download failed (status ${response.status}).`)
  }
  if (response.url !== '' && !isTrustedDownload(response.url)) {
    throw new SirusError(
      'policy_denied',
      'The download was sent to an address that is not trusted.',
    )
  }
  const header = Number(response.headers.get('content-length'))
  const total = Number.isInteger(header) && header > 0 ? header : undefined
  if (total !== undefined && total > MAX_ARCHIVE_BYTES) {
    throw new SirusError('tool_failed', 'The download is larger than expected.')
  }
  const hash = createHash('sha256')
  let bytes = 0
  const meter = measuring(hash, (received) => {
    bytes = received
    options.onBytes?.(received, total)
  })
  await pipeline(
    Readable.fromWeb(response.body),
    meter,
    createWriteStream(destination, { mode: 0o600 }),
  )
  if (total !== undefined && bytes !== total) {
    throw new SirusError('tool_failed', 'The download stopped early. Try again.')
  }
  return { bytes, sha256: hash.digest('hex') }
}
