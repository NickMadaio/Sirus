import { afterEach, describe, expect, it } from 'vitest'
import { getField, getString, getTags, parseNote, serializeNote, setField } from './frontmatter.js'
import { extractLinks } from './links.js'
import { appendToLogBlock, findSection, listHeadings, replaceSection } from './sections.js'
import { appendFact, factsPath } from './facts.js'
import { createNoteWriter } from './note-writer.js'
import { slugify, writeSessionNote } from './session-note.js'
import { cleanupTemp, fixedClock, makeBrain, tempDir } from './test-helpers.js'
import { promises as fsp } from 'node:fs'
import path from 'node:path'

afterEach(cleanupTemp)

describe('frontmatter', () => {
  const text =
    '---\n# comment\nzeta: 1\ntags:\n  - a\n  - "b c"\nproject: "[[Projects/X]]"\ncustom: {a: 1}\n---\nBody\n'
  it('round-trips byte-for-byte and keeps unknown keys', () => {
    expect(serializeNote(parseNote(text))).toBe(text)
    const crlf = text.replaceAll('\n', '\r\n')
    expect(serializeNote(parseNote(crlf))).toBe(crlf)
  })
  it('reads fields, lists and tags', () => {
    const note = parseNote(text)
    expect(getString(note, 'zeta')).toBe('1')
    expect(getString(note, 'project')).toBe('[[Projects/X]]')
    expect(getTags(note)).toEqual(['a', 'b c'])
    expect(getField(note, 'none')).toBeUndefined()
    expect(getTags(parseNote('---\ntags: [x, y]\n---\n'))).toEqual(['x', 'y'])
    expect(getTags(parseNote('---\ntags: solo\n---\n'))).toEqual(['solo'])
    expect(getTags(parseNote('no frontmatter'))).toEqual([])
  })
  it('sets one key without reordering the others', () => {
    const next = serializeNote(
      setField(setField(parseNote(text), 'zeta', 'two\nlines'), 'status', ['x', 'y z']),
    )
    expect(next).toContain('zeta: two lines')
    expect(next).toContain('status: [x, y z]')
    expect(next.indexOf('zeta')).toBeLessThan(next.indexOf('tags'))
    expect(next).toContain('custom: {a: 1}')
    expect(serializeNote(setField(parseNote('plain'), 'a', 3))).toBe('---\na: 3\n---\nplain')
  })
  it('treats unclosed frontmatter as body', () => {
    expect(parseNote('---\na: 1\n').frontmatter).toBeNull()
  })
})

describe('sections and log blocks', () => {
  it('lists headings outside code fences', () => {
    const body = '# A\n```\n# not\n```\n## B ##\n'
    expect(listHeadings(body).map((h) => h.text)).toEqual(['A', 'B'])
    expect(findSection(body, '## b')?.heading.level).toBe(2)
    expect(findSection(body, 'zzz')).toBeNull()
  })
  it('replaces a nested section only up to the next same-or-higher heading', () => {
    const text = '# T\n## A\nold\n### Sub\ndeep\n## B\nkeep\n'
    expect(replaceSection(text, 'A', 'new')?.text).toBe('# T\n## A\n\nnew\n\n## B\nkeep\n')
  })
  it('appends inside an existing block and creates one when missing', () => {
    const withBlock = '# T\n\n<!-- brain:log -->\n- a\n<!-- /brain:log -->\n\nafter\n'
    expect(appendToLogBlock(withBlock, '- b')).toBe(
      '# T\n\n<!-- brain:log -->\n- a\n- b\n<!-- /brain:log -->\n\nafter\n',
    )
    expect(appendToLogBlock('# T\n', '- b')).toBe(
      '# T\n\n<!-- brain:log -->\n- b\n<!-- /brain:log -->\n',
    )
    expect(appendToLogBlock('', '- b')).toContain('<!-- brain:log -->')
    const sec = '# T\n## A\ntext\n\n## B\nx\n'
    expect(appendToLogBlock(sec, '- n', 'A')).toBe(
      '# T\n## A\ntext\n\n<!-- brain:log -->\n- n\n<!-- /brain:log -->\n\n## B\nx\n',
    )
    expect(appendToLogBlock('# T\n', '- n', 'New')).toContain('## New\n\n<!-- brain:log -->\n- n')
  })
  it('extracts links', () => {
    expect(extractLinks('[[A]] [[B|alias]] [[C#Head]] [[a.md]] [[ ]]')).toEqual(['a', 'b', 'c'])
  })
})

describe('session notes and facts', () => {
  it('writes a session note with frontmatter, summary, decisions, files and links', async () => {
    const base = await tempDir()
    const brain = await makeBrain(base)
    const writer = createNoteWriter({ brain })
    const session = {
      id: 's-1',
      title: 'Fix the export crash',
      project: 'Projects/Export Tool',
      startedAt: '2026-12-02T09:00:00Z',
      summary: 'Found the null.',
      decisions: ['Guard it'],
      filesTouched: ['src/export.ts'],
      links: ['Areas/Quality'],
      turns: 12,
    }
    const result = await writeSessionNote({ brain, writer, session })
    expect(result.ok && result.path).toBe('Agents/Sessions/2026/2026-12-02-fix-the-export-crash.md')
    const text = await fsp.readFile(
      path.join(brain.root, 'Agents/Sessions/2026/2026-12-02-fix-the-export-crash.md'),
      'utf8',
    )
    expect(text).toContain('type: session')
    expect(text).toContain('created_by: sirus')
    expect(text).toContain('project: "[[Projects/Export Tool]]"')
    expect(text).toContain('turns: 12')
    expect(text).toContain('- `src/export.ts`')
    expect(text).toContain('[[Projects/Export Tool]]')
    const again = await writeSessionNote({ brain, writer, session })
    expect(again.ok && again.path).toMatch(/fix-the-export-crash-s-1\.md$/)
  })
  it('links the daily note when there is no project, and slugs safely', async () => {
    const base = await tempDir()
    const brain = await makeBrain(base)
    const writer = createNoteWriter({ brain })
    const result = await writeSessionNote({
      brain,
      writer,
      session: {
        id: 'x',
        title: 'CON',
        startedAt: '2026-12-02T09:00:00Z',
        endedAt: '2026-12-02T10:00:00Z',
        summary: '',
      },
    })
    expect(result.ok && result.after).toContain('[[Agents/Daily/2026-12-02]]')
    expect(result.ok && result.after).toContain('status: closed')
    expect(slugify('CON')).toBe('s-con')
    expect(slugify('???')).toBe('session')
    expect(slugify('a'.repeat(100)).length).toBeLessThanOrEqual(48)
  })
  it('rejects an invalid session', async () => {
    const base = await tempDir()
    const brain = await makeBrain(base)
    await expect(
      writeSessionNote({
        brain,
        writer: createNoteWriter({ brain }),
        session: { id: '', title: 'x', startedAt: 'bad', summary: '' },
      }),
    ).rejects.toThrow()
  })
  it('appends facts in a log block under the project heading', async () => {
    const base = await tempDir()
    const brain = await makeBrain(base)
    const writer = createNoteWriter({ brain, clock: fixedClock })
    await appendFact({ brain, writer, fact: 'Prefers tabs' })
    await appendFact({ brain, writer, fact: 'Uses pnpm', project: 'Export Tool' })
    const text = (await writer.read(factsPath(brain)))?.content ?? ''
    expect(text).toContain('## General')
    expect(text).toContain('## Export Tool')
    expect(text).toMatch(/\[sirus\] Prefers tabs/)
    expect(text).toMatch(/\[sirus\] Uses pnpm/)
  })
})
