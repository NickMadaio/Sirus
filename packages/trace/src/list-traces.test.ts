import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { listTraces } from './list-traces.js'
import { record, turnRecords } from './test-support.js'

let dir: string
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'sirus-trace-'))
})
afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

async function save(day: string, turnId: string, records: readonly object[]): Promise<void> {
  await mkdir(join(dir, day), { recursive: true })
  await writeFile(
    join(dir, day, `${turnId}.jsonl`),
    records.map((r) => `${JSON.stringify(r)}\n`).join(''),
  )
}

describe('listTraces', () => {
  it('summarises traces, newest first', async () => {
    await save('2026-03-05', 'old', turnRecords('old', Date.parse('2026-03-05T10:00:00Z')))
    await save('2026-03-06', 'new', turnRecords('new', Date.parse('2026-03-06T09:00:00Z')))
    const out = await listTraces(dir)
    expect(out.map((s) => s.turnId)).toEqual(['new', 'old'])
    expect(out[0]).toMatchObject({
      recordCount: 3,
      finalState: 'done',
      start: '2026-03-06T09:00:00.000Z',
      end: '2026-03-06T09:00:02.000Z',
      path: join(dir, '2026-03-06', 'new.jsonl'),
    })
  })

  it('leaves finalState undefined when no turn.state was recorded', async () => {
    await save('2026-03-05', 'open', [record('open')])
    expect((await listTraces(dir))[0]?.finalState).toBeUndefined()
  })

  it('filters by since and applies limit', async () => {
    await save('2026-03-04', 'a', turnRecords('a', Date.parse('2026-03-04T10:00:00Z')))
    await save('2026-03-05', 'b', turnRecords('b', Date.parse('2026-03-05T10:00:00Z')))
    await save('2026-03-05', 'c', turnRecords('c', Date.parse('2026-03-05T11:00:00Z')))
    const since = Date.parse('2026-03-05T10:30:00Z')
    expect((await listTraces(dir, { since })).map((s) => s.turnId)).toEqual(['c'])
    expect((await listTraces(dir, { limit: 2 })).map((s) => s.turnId)).toEqual(['c', 'b'])
    expect(await listTraces(dir, { limit: 0 })).toEqual([])
  })

  it('ignores empty files, stray names and a missing directory', async () => {
    await save('2026-03-05', 'empty', [])
    await mkdir(join(dir, 'not-a-date'), { recursive: true })
    await writeFile(join(dir, 'stray.txt'), 'x')
    await writeFile(join(dir, '2026-03-05', 'notes.txt'), 'x')
    expect(await listTraces(dir)).toEqual([])
    expect(await listTraces(join(dir, 'absent'))).toEqual([])
  })
})
