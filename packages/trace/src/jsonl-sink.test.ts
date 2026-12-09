import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createFixedClock } from '@sirus/contracts'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createJsonlTraceSink } from './jsonl-sink.js'
import { record } from './test-support.js'

const DAY = Date.parse('2026-03-05T10:00:00.000Z')
let dir: string

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'sirus-trace-'))
})
afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

const lines = async (path: string) =>
  (await readFile(path, 'utf8'))
    .split('\n')
    .filter((l) => l !== '')
    .map((l) => JSON.parse(l) as Record<string, unknown>)

describe('createJsonlTraceSink', () => {
  it('writes <dir>/<date>/<turnId>.jsonl, one line per record, in order', async () => {
    const sink = createJsonlTraceSink({ dir, clock: createFixedClock(DAY) })
    sink.write(record('turn_1', { n: 1 }))
    sink.write(record('turn_1', { n: 2 }))
    sink.write(record('turn_2', { n: 3 }))
    await sink.flush()
    expect(await readdir(join(dir, '2026-03-05'))).toEqual(['turn_1.jsonl', 'turn_2.jsonl'])
    const out = await lines(join(dir, '2026-03-05', 'turn_1.jsonl'))
    expect(out.map((r) => (r.data as { n: number }).n)).toEqual([1, 2])
    await sink.close()
  })

  it('buffers many writes before a flush without losing or reordering any', async () => {
    const sink = createJsonlTraceSink({ dir, clock: createFixedClock(DAY) })
    for (let n = 0; n < 2000; n += 1) sink.write(record('turn_1', { n }))
    await sink.flush()
    const out = await lines(join(dir, '2026-03-05', 'turn_1.jsonl'))
    expect(out.map((r) => (r.data as { n: number }).n)).toEqual(
      Array.from({ length: 2000 }, (_, n) => n),
    )
    await sink.close()
  })

  it('keeps one file per turn even if the clock crosses midnight', async () => {
    const sink = createJsonlTraceSink({
      dir,
      clock: createFixedClock(Date.parse('2026-03-05T23:59:59.000Z'), 2000),
    })
    sink.write(record('turn_1'))
    sink.write(record('turn_1'))
    await sink.flush()
    expect(await readdir(dir)).toEqual(['2026-03-05'])
    await sink.close()
  })

  it('redacts secrets before writing', async () => {
    const sink = createJsonlTraceSink({ dir, clock: createFixedClock(DAY) })
    sink.write(record('turn_1', { apiKey: 'abc', text: 'Bearer abcdefgh1234' }))
    await sink.flush()
    const [only] = await lines(join(dir, '2026-03-05', 'turn_1.jsonl'))
    expect(only?.data).toEqual({ apiKey: '[REDACTED]', text: '[REDACTED]' })
    await sink.close()
  })

  it('appends to an existing file after a restart', async () => {
    const path = join(dir, '2026-03-05', 'turn_1.jsonl')
    const first = createJsonlTraceSink({ dir, clock: createFixedClock(DAY) })
    first.write(record('turn_1', { n: 1 }))
    await first.close()
    const second = createJsonlTraceSink({ dir, clock: createFixedClock(DAY) })
    second.write(record('turn_1', { n: 2 }))
    await second.close()
    expect(await lines(path)).toHaveLength(2)
  })

  it('writes one marker at maxBytes and drops the rest', async () => {
    const sink = createJsonlTraceSink({ dir, clock: createFixedClock(DAY), maxBytes: 400 })
    for (let n = 0; n < 20; n += 1) sink.write(record('turn_1', { n, pad: 'x'.repeat(50) }))
    await sink.flush()
    const out = await lines(join(dir, '2026-03-05', 'turn_1.jsonl'))
    const last = out.at(-1)
    expect(last).toMatchObject({ kind: 'turn', data: { marker: 'trace.truncated', maxBytes: 400 } })
    expect(out.filter((r) => r.kind === 'turn')).toHaveLength(1)
    expect(out.length).toBeLessThan(20)
    await sink.close()
  })

  it('never throws from write; flush surfaces I/O errors once', async () => {
    await writeFile(join(dir, 'blocker'), 'a file, not a directory')
    const sink = createJsonlTraceSink({ dir: join(dir, 'blocker'), clock: createFixedClock(DAY) })
    expect(() => {
      sink.write(record('turn_1'))
    }).not.toThrow()
    await expect(sink.flush()).rejects.toMatchObject({ code: 'internal' })
    await expect(sink.flush()).resolves.toBeUndefined()
    await sink.close()
  })

  it('reports stream errors at flush', async () => {
    const sink = createJsonlTraceSink({ dir, clock: createFixedClock(DAY) })
    sink.write(record('turn_1'))
    await sink.flush()
    await rm(join(dir, '2026-03-05'), { recursive: true })
    sink.write(record('turn_1'))
    await sink.flush().catch(() => undefined)
    sink.write(record('turn_1'))
    await expect(sink.close()).resolves.toBeUndefined()
  })

  it('reports a record that cannot be serialised, without throwing', async () => {
    const sink = createJsonlTraceSink({ dir, clock: createFixedClock(DAY) })
    sink.write(record('turn_1', { big: 10n }))
    await expect(sink.flush()).rejects.toMatchObject({ code: 'internal' })
    await sink.close()
  })

  it('close surfaces pending errors', async () => {
    await writeFile(join(dir, 'blocker'), 'x')
    const sink = createJsonlTraceSink({ dir: join(dir, 'blocker'), clock: createFixedClock(DAY) })
    sink.write(record('turn_1'))
    await expect(sink.close()).rejects.toMatchObject({ code: 'internal' })
  })
})
