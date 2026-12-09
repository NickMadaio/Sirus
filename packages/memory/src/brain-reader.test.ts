import { promises as fsp } from 'node:fs'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createBrainIndex } from './brain-index.js'
import { createBrainReader, MAX_READ_BYTES, type BrainReader } from './brain-reader.js'
import { cleanupTemp, makeBrain, tempDir } from './test-helpers.js'

afterEach(cleanupTemp)

/** A new brain already holds two starter notes under Agents/. */
const STARTER = 2

async function setup(files: Readonly<Record<string, string>>) {
  const base = await tempDir()
  const brain = await makeBrain(base)
  for (const [rel, text] of Object.entries(files)) {
    await fsp.mkdir(path.dirname(path.join(brain.root, rel)), { recursive: true })
    await fsp.writeFile(path.join(brain.root, rel), text)
  }
  const index = createBrainIndex({ dbPath: path.join(base, 'appdata', 'index.db') })
  const reader: BrainReader = createBrainReader({ root: brain.root, index, minSyncGapMs: 0 })
  return { base, brain, index, reader }
}

describe('brain reader', () => {
  it('counts and lists notes, newest first, never listing .brain', async () => {
    const { reader, brain } = await setup({
      'Projects/Alpha.md': '# Alpha\nplan',
      'Inbox/Beta.md': '# Beta\nidea',
    })
    const later = new Date(Date.now() + 60_000)
    await fsp.utimes(path.join(brain.root, 'Inbox/Beta.md'), later, later)
    expect((await reader.info()).noteCount).toBe(2 + STARTER)
    const notes = await reader.list()
    expect(notes.slice(0, 1).map((n) => n.path)).toEqual(['Inbox/Beta.md'])
    expect(notes.map((n) => n.path)).toContain('Projects/Alpha.md')
    expect(notes.some((n) => n.path.startsWith('.brain'))).toBe(false)
  })

  it('searches with snippets that carry no highlight brackets', async () => {
    const { reader } = await setup({ 'a.md': '# Tomato\nwatering schedule for tomato plants' })
    const hits = await reader.search('tomato')
    expect(hits[0]?.path).toBe('a.md')
    expect(hits[0]?.snippet).not.toMatch(/[[\]]/)
    expect(await reader.search('   ')).toEqual([])
  })

  it('reads a note: frontmatter stripped, tags, title, resolved and unresolved links', async () => {
    const { reader } = await setup({
      'Projects/Alpha.md':
        '---\ntags: [work]\nsecret: x\n---\n# Alpha\nSee [[Beta]] and [[Missing|gone]] and [[Inbox/Beta#Part]].',
      'Inbox/Beta.md': '# Beta',
    })
    const note = await reader.read('Projects/Alpha.md')
    expect(note?.title).toBe('Alpha')
    expect(note?.tags).toEqual(['work'])
    expect(note?.body).not.toContain('secret')
    expect(note?.links).toEqual([
      { target: 'beta', path: 'Inbox/Beta.md' },
      { target: 'missing', path: null },
      { target: 'inbox/beta', path: 'Inbox/Beta.md' },
    ])
  })

  it('returns null for a note that is not there and rejects traversal and .brain', async () => {
    const { reader } = await setup({ 'a.md': '# A' })
    expect(await reader.read('nope.md')).toBeNull()
    await expect(reader.read('../outside.md')).rejects.toThrow(/outside the brain/)
    await expect(reader.read('/etc/passwd')).rejects.toThrow(/outside the brain/)
    await expect(reader.read('.brain/brain.json')).rejects.toThrow(/outside the brain/)
  })

  it('refuses a symlink that leaves the brain, and does not index it', async () => {
    const { reader, base, brain } = await setup({ 'a.md': '# A' })
    const outside = path.join(base, 'secret.md')
    await fsp.writeFile(outside, '# Secret\nhunter2')
    await fsp.symlink(outside, path.join(brain.root, 'link.md'))
    await expect(reader.read('link.md')).rejects.toThrow(/outside the brain/)
    expect(await reader.search('hunter2')).toEqual([])
    expect((await reader.list()).map((n) => n.path)).not.toContain('link.md')
  })

  it('finds backlinks', async () => {
    const { reader } = await setup({
      'a.md': '# A\nsee [[b]]',
      'b.md': '# B',
      'c.md': '# C\n[[B]] too',
    })
    const back = await reader.backlinks('b.md')
    expect(back.map((n) => n.path)).toEqual(['a.md', 'c.md'])
    expect(back[0]?.title).toBe('A')
  })

  it('cuts a very large note and says so', async () => {
    const { reader } = await setup({ 'big.md': `# Big\n${'x'.repeat(300_000)}` })
    const note = await reader.read('big.md')
    expect(note?.truncated).toBe(true)
    expect(note?.body.length).toBeLessThanOrEqual(200_000)
  })

  it('picks up a note added after the first read', async () => {
    const { reader, brain } = await setup({ 'a.md': '# A' })
    expect((await reader.info()).noteCount).toBe(1 + STARTER)
    await fsp.writeFile(path.join(brain.root, 'new.md'), '# New')
    expect((await reader.info()).noteCount).toBe(2 + STARTER)
  })

  it('reads only a bounded prefix of a huge note, and takes its links from that prefix', async () => {
    const filler = 'x'.repeat(MAX_READ_BYTES + 1_000_000)
    const { reader } = await setup({
      'a.md': '# A',
      'huge.md': `# Huge\nearly [[a]]\n${filler}\nlate [[nowhere-late]]`,
    })
    const note = await reader.read('huge.md')
    expect(note?.truncated).toBe(true)
    expect(note?.links.map((l) => l.target)).toEqual(['a'])
  })

  it('opens a note whose name starts with two dots', async () => {
    const { reader } = await setup({ '..draft.md': '# Draft' })
    expect((await reader.read('..draft.md'))?.title).toBe('Draft')
  })
})
