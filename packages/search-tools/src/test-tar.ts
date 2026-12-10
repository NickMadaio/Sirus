import { gzipSync } from 'node:zlib'

export interface TarEntry {
  readonly name: string
  readonly data?: string
  readonly type?: string
  readonly mode?: number
}

function field(value: string, length: number): Buffer {
  const buffer = Buffer.alloc(length)
  buffer.write(value, 'utf8')
  return buffer
}

function header(entry: TarEntry, size: number): Buffer {
  const block = Buffer.alloc(512)
  field(entry.name, 100).copy(block, 0)
  field(`${(entry.mode ?? 0o755).toString(8).padStart(7, '0')}\0`, 8).copy(block, 100)
  field(`${size.toString(8).padStart(11, '0')}\0`, 12).copy(block, 124)
  block.write(entry.type ?? '0', 156)
  block.fill(0x20, 148, 156)
  let sum = 0
  for (const byte of block) sum += byte
  field(`${sum.toString(8).padStart(6, '0')}\0 `, 8).copy(block, 148)
  return block
}

/** A minimal tar.gz writer for tests. */
export function buildTarGz(entries: readonly TarEntry[]): Buffer {
  const parts = entries.flatMap((entry) => {
    const data = Buffer.from(entry.data ?? '', 'utf8')
    const padding = Buffer.alloc((512 - (data.length % 512)) % 512)
    return [header(entry, data.length), data, padding]
  })
  return gzipSync(Buffer.concat([...parts, Buffer.alloc(1024)]))
}
