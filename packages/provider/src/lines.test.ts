import { describe, expect, it } from 'vitest'
import { decodeText, splitLines } from './lines.js'
import { bytePieces, collect } from './fake-fetch.testing.js'

async function* from<T>(items: readonly T[]): AsyncGenerator<T> {
  for (const item of items) yield await Promise.resolve(item)
}

describe('splitLines', () => {
  it('joins a line split across pieces and splits pieces holding several lines', async () => {
    expect(await collect(splitLines(from(['ab', 'c\nd', 'e\nf\n'])))).toEqual(['abc', 'de', 'f'])
  })
  it('strips carriage returns and yields an unterminated last line', async () => {
    expect(await collect(splitLines(from(['a\r\nb\r', '\nc\r'])))).toEqual(['a', 'b', 'c'])
  })
  it('keeps blank lines between records', async () => {
    expect(await collect(splitLines(from(['a\n\nb\n'])))).toEqual(['a', '', 'b'])
  })
})

describe('decodeText', () => {
  it('keeps multi-byte characters intact when bytes are split', async () => {
    const pieces = bytePieces('café ☕ ok', 1)
    expect((await collect(decodeText(from(pieces)))).join('')).toBe('café ☕ ok')
  })
  it('flushes a dangling partial character without throwing', async () => {
    const bytes = new TextEncoder().encode('☕').slice(0, 2)
    expect((await collect(decodeText(from([bytes])))).join('')).toBe('�')
  })
})
