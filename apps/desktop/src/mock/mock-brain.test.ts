import { describe, expect, it } from 'vitest'
import { createMockBrain } from './mock-brain.js'

describe('mock brain', () => {
  it('reports a small sample brain', async () => {
    const info = await createMockBrain().info()
    expect(info).toMatchObject({ available: true, readOnly: false })
    expect(info.available && info.noteCount).toBeGreaterThanOrEqual(4)
  })

  it('lists notes and searches by words in the title or body', async () => {
    const brain = createMockBrain()
    const all = await brain.notes()
    expect(all.notes.length).toBeGreaterThanOrEqual(4)
    const found = await brain.notes({ q: 'embedding' })
    expect(found.notes.length).toBeGreaterThan(0)
    expect(found.notes[0]?.snippet).toBeTruthy()
    expect((await brain.notes({ q: 'zzzz-nothing' })).notes).toEqual([])
    expect((await brain.notes({ limit: 2 })).notes).toHaveLength(2)
  })

  it('reads a note with resolved links, and finds its backlinks', async () => {
    const brain = createMockBrain()
    const note = await brain.note('Projects/Embedding Models.md')
    expect(note.links.some((link) => link.path !== null)).toBe(true)
    const target = note.links.find((link) => link.path !== null)?.path ?? ''
    const back = await brain.backlinks(target)
    expect(back.notes.map((n) => n.path)).toContain('Projects/Embedding Models.md')
  })

  it('refuses a missing note and a path outside the brain', async () => {
    const brain = createMockBrain()
    await expect(brain.note('Nope.md')).rejects.toMatchObject({ status: 404 })
    await expect(brain.note('../x.md')).rejects.toMatchObject({ status: 403 })
  })
})
