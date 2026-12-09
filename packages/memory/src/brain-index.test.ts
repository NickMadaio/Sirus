import { promises as fsp } from 'node:fs'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createBrainIndex, toMatchQuery } from './brain-index.js'
import { createNoteWriter } from './note-writer.js'
import { writeSessionNote } from './session-note.js'
import { cleanupTemp, makeBrain, tempDir } from './test-helpers.js'

afterEach(cleanupTemp)

async function setup() {
  const base = await tempDir()
  const brain = await makeBrain(base)
  const index = createBrainIndex({ dbPath: path.join(base, 'appdata', 'index.db') })
  await fsp.mkdir(path.join(base, 'appdata'), { recursive: true })
  return { base, brain, index }
}

describe('brain index', () => {
  it('lives outside the brain and searches title, body and tags with ranking', async () => {
    const base = await tempDir()
    await fsp.mkdir(path.join(base, 'appdata'))
    const brain = await makeBrain(base)
    const dbPath = path.join(base, 'appdata', 'index.db')
    const index = createBrainIndex({ dbPath })
    const write = (rel: string, text: string) => fsp.writeFile(path.join(brain.root, rel), text)
    await write('Inbox/a.md', '---\ntags: [gardening]\n---\n# Tomato notes\nWatering schedule')
    await write(
      'Inbox/b.md',
      '# Other\nThe tomato appears once in passing, among many other words about cars.',
    )
    const report = await index.sync(brain.root)
    expect(report.added).toBeGreaterThanOrEqual(2)
    const hits = index.search('tomato')
    expect(hits[0]?.path).toBe('Inbox/a.md')
    expect(hits.map((h) => h.path)).toContain('Inbox/b.md')
    expect(index.search('gardening')[0]?.path).toBe('Inbox/a.md')
    expect(index.search('watering')[0]?.snippet).toContain('[')
    expect(index.search('???')).toEqual([])
    expect(await fsp.stat(dbPath)).toBeDefined()
    expect(Object.keys(await fsp.readdir(brain.root))).not.toContain('index.db')
    index.close()
  })

  it('reindexes only what changed, and drops removed notes', async () => {
    const { brain, index } = await setup()
    const file = path.join(brain.root, 'Inbox/a.md')
    await fsp.writeFile(file, 'alpha content')
    const first = await index.sync(brain.root)
    const second = await index.sync(brain.root)
    expect(second).toMatchObject({ added: 0, updated: 0, removed: 0 })
    expect(second.unchanged).toBe(first.added)
    await fsp.writeFile(file, 'beta content here now')
    expect(await index.sync(brain.root)).toMatchObject({ updated: 1 })
    expect(index.search('alpha')).toEqual([])
    expect(index.search('beta')).toHaveLength(1)
    await fsp.rm(file)
    expect(await index.sync(brain.root)).toMatchObject({ removed: 1 })
    expect(index.search('beta')).toEqual([])
    index.close()
  })

  it('stores wikilinks and answers backlinks (plain, alias, heading)', async () => {
    const { brain, index } = await setup()
    const write = (rel: string, text: string) => fsp.writeFile(path.join(brain.root, rel), text)
    await write('Projects/Export Tool.md', '# Export Tool')
    await write('Inbox/one.md', 'see [[Export Tool]]')
    await write('Inbox/two.md', 'see [[Projects/Export Tool|the tool]] and [[Export Tool#Goals]]')
    await write('Inbox/three.md', 'nothing')
    await index.sync(brain.root)
    expect(index.backlinks('Projects/Export Tool.md')).toEqual(['Inbox/one.md', 'Inbox/two.md'])
    expect(index.backlinks('Inbox/three.md')).toEqual([])
    index.close()
  })

  it('skips hidden folders and keeps the index outside .brain', async () => {
    const { brain, index } = await setup()
    await fsp.writeFile(path.join(brain.root, '.brain', 'x.md'), 'secretword')
    await index.sync(brain.root)
    expect(index.search('secretword')).toEqual([])
    index.close()
  })

  it('"that bug we fixed last week" finds the right session note', async () => {
    const { brain, index } = await setup()
    const writer = createNoteWriter({ brain })
    const mk = (id: string, title: string, summary: string) =>
      writeSessionNote({
        brain,
        writer,
        session: {
          id,
          title,
          startedAt: '2026-12-02T09:00:00Z',
          summary,
          decisions: [],
          filesTouched: [],
        },
      })
    await mk('s1', 'Plan the home screen', 'Sketched the sidebar layout and colors.')
    await mk(
      's2',
      'Fix the export crash',
      'The export bug was a null filename; we fixed it by guarding the path.',
    )
    await mk('s3', 'Research local models', 'Compared quantizations for the router model.')
    await index.sync(brain.root)
    const hits = index.search('that bug we fixed last week')
    expect(hits[0]?.path).toContain('fix-the-export-crash')
    index.close()
  })

  it('builds a match query that drops stopwords', () => {
    expect(toMatchQuery('The bug we fixed')).toBe('"bug"* OR "fixed"*')
    expect(toMatchQuery('the')).toBe('"the"*')
    expect(toMatchQuery('')).toBeNull()
  })
})
