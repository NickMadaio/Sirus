import { createReadStream, createWriteStream } from 'node:fs'
import { mkdir, open, writeFile } from 'node:fs/promises'
import { dirname, join, resolve, sep } from 'node:path'
import { Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { createInflateRaw } from 'node:zlib'
import { SirusError } from '@sirus/contracts'

/** Limits that make a hostile archive harmless: a zip bomb stops at the first one it crosses. */
export const MAX_ENTRIES = 20_000
export const MAX_UNPACKED_BYTES = 2 * 1024 * 1024 * 1024

const EOCD_SIGNATURE = 0x06054b50
const CENTRAL_SIGNATURE = 0x02014b50
const LOCAL_SIGNATURE = 0x04034b50
const UNIX_HOST = 3
const SYMLINK = 0o120000
const FILE_TYPE_MASK = 0o170000

interface ZipEntry {
  readonly name: string
  readonly method: number
  readonly compressedSize: number
  readonly size: number
  readonly localOffset: number
  readonly mode: number | undefined
  readonly isDirectory: boolean
  readonly isSymlink: boolean
}

const unsafe = (why: string): SirusError =>
  new SirusError('policy_denied', `The browser archive was refused: ${why}.`)

/** A safe relative path inside the archive, or a refusal. Absolute paths and `..` are never accepted. */
export function cleanEntryName(raw: string): string {
  const name = raw.replaceAll('\\', '/')
  if (name.includes('\0')) throw unsafe('a name contains a null byte')
  if (name.startsWith('/') || /^[A-Za-z]:/.test(name)) throw unsafe(`"${raw}" is an absolute path`)
  if (name.split('/').includes('..')) throw unsafe(`"${raw}" leaves the folder`)
  return name
}

function findEndRecord(tail: Buffer): number {
  for (let at = tail.length - 22; at >= 0; at -= 1) {
    if (tail.readUInt32LE(at) === EOCD_SIGNATURE) return at
  }
  throw unsafe('it is not a zip file')
}

function parseEntry(central: Buffer, at: number): { entry: ZipEntry; next: number } {
  if (central.length < at + 46 || central.readUInt32LE(at) !== CENTRAL_SIGNATURE) {
    throw unsafe('the file list is damaged')
  }
  const flags = central.readUInt16LE(at + 8)
  const nameLength = central.readUInt16LE(at + 28)
  const extraLength = central.readUInt16LE(at + 30)
  const commentLength = central.readUInt16LE(at + 32)
  const attributes = central.readUInt32LE(at + 38)
  const hostIsUnix = central.readUInt16LE(at + 4) >>> 8 === UNIX_HOST
  const mode = hostIsUnix ? attributes >>> 16 : undefined
  if ((flags & 1) !== 0) throw unsafe('an entry is encrypted')
  const name = cleanEntryName(central.toString('utf8', at + 46, at + 46 + nameLength))
  const method = central.readUInt16LE(at + 10)
  if (method !== 0 && method !== 8) throw unsafe(`"${name}" uses an unsupported compression`)
  return {
    next: at + 46 + nameLength + extraLength + commentLength,
    entry: {
      name,
      method,
      compressedSize: central.readUInt32LE(at + 20),
      size: central.readUInt32LE(at + 24),
      localOffset: central.readUInt32LE(at + 42),
      mode,
      isDirectory: name.endsWith('/'),
      isSymlink: mode !== undefined && (mode & FILE_TYPE_MASK) === SYMLINK,
    },
  }
}

async function readEntries(path: string): Promise<readonly ZipEntry[]> {
  const handle = await open(path, 'r')
  try {
    const { size } = await handle.stat()
    const tailLength = Math.min(size, 22 + 0xffff)
    const tail = Buffer.alloc(tailLength)
    await handle.read(tail, 0, tailLength, size - tailLength)
    const end = findEndRecord(tail)
    const count = tail.readUInt16LE(end + 10)
    const centralSize = tail.readUInt32LE(end + 12)
    const centralOffset = tail.readUInt32LE(end + 16)
    if (count === 0xffff || centralSize === 0xffffffff || centralOffset === 0xffffffff) {
      throw unsafe('zip64 archives are not supported')
    }
    if (count > MAX_ENTRIES) throw unsafe('it holds too many files')
    if (centralOffset + centralSize > size) throw unsafe('the file list is damaged')
    const central = Buffer.alloc(centralSize)
    await handle.read(central, 0, centralSize, centralOffset)
    const entries: ZipEntry[] = []
    let at = 0
    for (let index = 0; index < count; index += 1) {
      const parsed = parseEntry(central, at)
      entries.push(parsed.entry)
      at = parsed.next
    }
    return entries
  } finally {
    await handle.close()
  }
}

async function dataStart(path: string, entry: ZipEntry): Promise<number> {
  const handle = await open(path, 'r')
  try {
    const header = Buffer.alloc(30)
    await handle.read(header, 0, 30, entry.localOffset)
    if (header.readUInt32LE(0) !== LOCAL_SIGNATURE) throw unsafe(`"${entry.name}" is damaged`)
    return entry.localOffset + 30 + header.readUInt16LE(26) + header.readUInt16LE(28)
  } finally {
    await handle.close()
  }
}

/** Passes bytes through and fails the moment more than `limit` have gone by. */
function limited(limit: number, name: string): Transform {
  let seen = 0
  return new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      seen += chunk.length
      if (seen > limit) callback(unsafe(`"${name}" is larger than it says`))
      else callback(null, chunk)
    },
    flush(callback) {
      if (seen === limit) callback()
      else callback(unsafe(`"${name}" is smaller than it says`))
    },
  })
}

async function extractFile(
  archive: string,
  entry: ZipEntry,
  target: string,
  mode: number,
): Promise<void> {
  await mkdir(dirname(target), { recursive: true })
  if (entry.size === 0) {
    await writeFile(target, '', { mode })
    return
  }
  const start = await dataStart(archive, entry)
  const source = createReadStream(archive, { start, end: start + entry.compressedSize - 1 })
  const sink = createWriteStream(target, { mode })
  const guard = limited(entry.size, entry.name)
  if (entry.method === 8) await pipeline(source, createInflateRaw(), guard, sink)
  else await pipeline(source, guard, sink)
}

const fileMode = (entry: ZipEntry): number => ((entry.mode ?? 0o644) & 0o755) | 0o600

export interface ExtractResult {
  readonly files: number
  readonly skippedLinks: number
}

/**
 * Unpack a zip into `destination`. Absolute paths, `..` entries, encrypted entries, zip64 and
 * oversized archives are refused; symbolic links are skipped (never created). Files keep their
 * owner and group execute bits, nothing more (no setuid).
 */
export async function extractZip(archive: string, destination: string): Promise<ExtractResult> {
  const root = resolve(destination)
  const entries = await readEntries(archive)
  const total = entries.reduce((sum, entry) => sum + entry.size, 0)
  if (total > MAX_UNPACKED_BYTES) throw unsafe('it would unpack to too much data')
  let files = 0
  let skippedLinks = 0
  await mkdir(root, { recursive: true })
  for (const entry of entries) {
    const target = resolve(join(root, entry.name))
    if (target !== root && !target.startsWith(root + sep))
      throw unsafe('an entry leaves the folder')
    if (entry.isSymlink) {
      skippedLinks += 1
    } else if (entry.isDirectory) {
      await mkdir(target, { recursive: true })
    } else {
      await extractFile(archive, entry, target, fileMode(entry))
      files += 1
    }
  }
  return { files, skippedLinks }
}
