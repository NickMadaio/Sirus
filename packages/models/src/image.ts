import { crc32, deflateSync } from 'node:zlib'

const SIZE = 96
const RADIUS = 30
const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])

function chunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.length)
  const body = Buffer.concat([Buffer.from(type), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(body) >>> 0)
  return Buffer.concat([length, body, crc])
}

function pixelRows(): Buffer {
  const rowBytes = SIZE * 3 + 1
  const raw = Buffer.alloc(rowBytes * SIZE)
  const centre = SIZE / 2
  for (let y = 0; y < SIZE; y += 1) {
    for (let x = 0; x < SIZE; x += 1) {
      const inside = (x - centre) ** 2 + (y - centre) ** 2 <= RADIUS ** 2
      const offset = y * rowBytes + 1 + x * 3
      raw[offset] = 255
      raw[offset + 1] = inside ? 0 : 255
      raw[offset + 2] = inside ? 0 : 255
    }
  }
  return raw
}

/** A small PNG of a red circle on white, base64-encoded, for the vision test. */
export function redCirclePngBase64(): string {
  const header = Buffer.alloc(13)
  header.writeUInt32BE(SIZE, 0)
  header.writeUInt32BE(SIZE, 4)
  header[8] = 8
  header[9] = 2
  return Buffer.concat([
    PNG_SIGNATURE,
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(pixelRows())),
    chunk('IEND', Buffer.alloc(0)),
  ]).toString('base64')
}
