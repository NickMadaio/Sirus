import { createReadStream } from 'node:fs'
import { chmod, mkdir, open, type FileHandle } from 'node:fs/promises'
import { dirname, join, resolve, sep } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { createGunzip } from 'node:zlib'
import { SirusError } from '@sirus/contracts'

export const MAX_TAR_ENTRIES = 1000
export const MAX_TAR_BYTES = 512 * 1024 * 1024
const BLOCK = 512

const unsafe = (why: string): SirusError =>
  new SirusError('policy_denied', `The search tools archive was refused: ${why}.`)

/** A safe relative path, or a refusal. Absolute paths and `..` are never accepted. */
export function cleanTarName(raw: string): string {
  const name = raw.replaceAll('\\', '/')
  if (name.includes('\0')) throw unsafe('a name contains a null byte')
  if (name.startsWith('/') || /^[A-Za-z]:/.test(name)) throw unsafe(`"${raw}" is an absolute path`)
  if (name.split('/').includes('..')) throw unsafe(`"${raw}" leaves the folder`)
  return name
}

interface Header {
  readonly name: string
  readonly size: number
  readonly mode: number
  readonly type: string
}

const text = (block: Buffer, from: number, to: number): string =>
  block.subarray(from, to).toString('utf8').split('\0')[0] ?? ''

function octal(block: Buffer, from: number, to: number): number {
  if (((block[from] ?? 0) & 0x80) !== 0) throw unsafe('it uses a size format SIRUS does not read')
  const value = Number.parseInt(text(block, from, to).trim() || '0', 8)
  if (!Number.isSafeInteger(value) || value < 0) throw unsafe('a header is damaged')
  return value
}

function checksumOk(block: Buffer): boolean {
  let sum = 0
  for (let i = 0; i < BLOCK; i += 1) sum += i >= 148 && i < 156 ? 32 : (block[i] ?? 0)
  return sum === octal(block, 148, 156)
}

function parseHeader(block: Buffer): Header {
  if (!checksumOk(block)) throw unsafe('a header is damaged')
  const prefix = text(block, 345, 500)
  const name = text(block, 0, 100)
  return {
    name: prefix === '' ? name : `${prefix}/${name}`,
    size: octal(block, 124, 136),
    mode: octal(block, 100, 108),
    type: text(block, 156, 157) || '0',
  }
}

export interface TarResult {
  readonly files: number
  readonly skippedLinks: number
}

interface Open {
  handle: FileHandle | undefined
  remaining: number
  padding: number
}

/**
 * Unpack a `.tar.gz` into `destination`. Absolute paths, `..` entries, devices, oversized and
 * over-long archives are refused; links are skipped (never created). Files keep their owner
 * execute bit and nothing more (no setuid).
 */
export async function extractTarGz(archive: string, destination: string): Promise<TarResult> {
  const root = resolve(destination)
  await mkdir(root, { recursive: true })
  let files = 0
  let skippedLinks = 0
  let entries = 0
  let total = 0
  let pending = Buffer.alloc(0)
  let current: Open | undefined

  const begin = async (header: Header): Promise<Open | undefined> => {
    entries += 1
    total += header.size
    if (entries > MAX_TAR_ENTRIES) throw unsafe('it holds too many files')
    if (total > MAX_TAR_BYTES) throw unsafe('it would unpack to too much data')
    const padding = (BLOCK - (header.size % BLOCK)) % BLOCK
    const skip: Open = { handle: undefined, remaining: header.size, padding }
    if (['x', 'g', 'L', 'K'].includes(header.type)) return skip
    if (header.type === '1' || header.type === '2') {
      skippedLinks += 1
      return skip
    }
    const target = resolve(join(root, cleanTarName(header.name)))
    if (target !== root && !target.startsWith(root + sep))
      throw unsafe('an entry leaves the folder')
    if (header.type === '5') {
      await mkdir(target, { recursive: true })
      return skip
    }
    if (header.type !== '0') throw unsafe(`it holds an unsupported entry type "${header.type}"`)
    await mkdir(dirname(target), { recursive: true })
    const handle = await open(target, 'w', 0o600)
    await chmod(target, (header.mode & 0o700) | 0o600)
    files += 1
    return { ...skip, handle }
  }

  const feed = async (): Promise<void> => {
    for (;;) {
      if (current !== undefined) {
        if (current.remaining > 0) {
          if (pending.length === 0) return
          const take = pending.subarray(0, Math.min(current.remaining, pending.length))
          await current.handle?.write(take)
          current.remaining -= take.length
          pending = pending.subarray(take.length)
          continue
        }
        if (pending.length < current.padding) return
        pending = pending.subarray(current.padding)
        await current.handle?.close()
        current = undefined
        continue
      }
      if (pending.length < BLOCK) return
      const block = pending.subarray(0, BLOCK)
      pending = pending.subarray(BLOCK)
      if (block.every((byte) => byte === 0)) continue
      current = await begin(parseHeader(block))
    }
  }

  // Some Node versions settle the pipeline with an AbortError when the consumer throws, so the
  // first failure of our own is kept and rethrown once the pipeline has settled.
  let failure: unknown
  try {
    await pipeline(createReadStream(archive), createGunzip(), async (source) => {
      try {
        for await (const chunk of source as AsyncIterable<Buffer>) {
          pending = Buffer.concat([pending, chunk])
          await feed()
        }
      } catch (error) {
        failure ??= error
        throw error
      }
    })
    if (current !== undefined) throw unsafe('it ends in the middle of a file')
  } catch (error) {
    throw failure ?? error
  } finally {
    await current?.handle?.close().catch(() => undefined)
  }
  return { files, skippedLinks }
}
