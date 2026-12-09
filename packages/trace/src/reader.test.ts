import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { parseTrace, readTrace } from './reader.js'
import { record } from './test-support.js'

let dir: string
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'sirus-trace-'))
})
afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

const good = (n: number) => JSON.stringify(record('t1', { n }))

describe('readTrace', () => {
  it('returns valid records and reports malformed lines by number', async () => {
    const path = join(dir, 't1.jsonl')
    const bad = JSON.stringify({ ts: 'nope', turnId: 't1', kind: 'tool.call', data: {} })
    const missing = JSON.stringify({ ts: record('t1').ts })
    const text = [good(1), '{broken', '', bad, missing, '[]', good(2), ''].join('\n')
    await writeFile(path, text)
    const result = await readTrace(path)
    expect(result.records.map((r) => r.data.n)).toEqual([1, 2])
    expect(result.malformed.map((m) => m.line)).toEqual([2, 4, 5, 6])
    expect(result.malformed[0]?.reason).toBe('not valid JSON')
    expect(result.malformed[1]?.reason).toMatch(/^ts:/)
    expect(result.malformed[3]?.reason).toMatch(/^record:/)
  })

  it('tolerates a truncated final line', async () => {
    const path = join(dir, 't1.jsonl')
    await writeFile(path, `${good(1)}\n{"ts":"2026`)
    const result = await readTrace(path)
    expect(result.records).toHaveLength(1)
    expect(result.malformed).toEqual([{ line: 2, reason: 'not valid JSON' }])
  })

  it('throws a SirusError for a missing file', async () => {
    await expect(readTrace(join(dir, 'nope.jsonl'))).rejects.toMatchObject({ code: 'internal' })
  })

  it('parseTrace handles empty text', () => {
    expect(parseTrace('')).toEqual({ records: [], malformed: [] })
  })
})
