import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { makeDocx, makePdf } from './__fixtures__/documents.js'
import { useSandbox } from './__fixtures__/kit.js'
import { chunkText } from './doc-units.js'
import { createReadDocumentTool } from './read-document.js'

const sandbox = useSandbox()
const tool = createReadDocumentTool()
const pageTexts = Array.from(
  { length: 30 },
  (_, i) => `Page ${i + 1} body text about topic ${i + 1}`,
)

describe('read_document: PDF', () => {
  it('lists a table of contents and returns the pages in range', async () => {
    const { workspace, ctx } = sandbox()
    await writeFile(join(workspace, 'doc.pdf'), makePdf(pageTexts))
    const result = await tool.run({ path: 'doc.pdf', startPage: 2, endPage: 3 }, ctx())
    expect(result.ok).toBe(true)
    expect(result.untrusted).toBe(true)
    expect(result.content).toContain('doc.pdf (pdf, 30 pages)')
    expect(result.content).toContain('page 30: Page 30 body text')
    expect(result.content).toContain('--- page 2 ---\nPage 2 body text about topic 2')
    expect(result.content).toContain('--- page 3 ---')
    expect(result.content).not.toContain('--- page 4 ---')
    expect(result.content).toContain('pages 4-30 not shown')
  })

  it('truncates at a page boundary within the char budget', async () => {
    const { workspace, ctx } = sandbox()
    await writeFile(join(workspace, 'doc.pdf'), makePdf(pageTexts))
    const result = await tool.run({ path: 'doc.pdf', maxChars: 500 }, ctx())
    expect(result.content).toMatch(
      /\[truncated at page \d+; 30 pages in all\. Call again with startPage=\d+/,
    )
    expect(result.data).toMatchObject({ pages: 30, truncated: true })
    expect(result.content.length).toBeLessThan(4000)
  })

  it('cuts inside a single page that exceeds the budget', async () => {
    const { workspace, ctx } = sandbox()
    await writeFile(
      join(workspace, 'one.pdf'),
      makePdf([Array.from({ length: 30 }, () => 'x'.repeat(60)).join('\n')]),
    )
    const result = await tool.run({ path: 'one.pdf', maxChars: 500 }, ctx())
    expect(result.content).toContain('[partial]')
    expect(result.content).toContain('truncated at page 1')
  })

  it('rejects out-of-range starts', async () => {
    const { workspace, ctx } = sandbox()
    await writeFile(join(workspace, 'doc.pdf'), makePdf(['a', 'b']))
    expect(await tool.run({ path: 'doc.pdf', startPage: 5 }, ctx())).toMatchObject({
      ok: false,
      error: { code: 'validation' },
    })
  })
})

describe('read_document: other formats', () => {
  it('reads DOCX text in sections', async () => {
    const { workspace, ctx } = sandbox()
    await writeFile(
      join(workspace, 'r.docx'),
      makeDocx(['Quarterly report', 'Revenue grew & costs fell.']),
    )
    const result = await tool.run({ path: 'r.docx' }, ctx())
    expect(result.content).toContain('r.docx (docx, 1 section)')
    expect(result.content).toContain('Quarterly report')
    expect(result.content).toContain('Revenue grew & costs fell.')
  })

  it('reads txt, md and csv directly and splits long text into sections', async () => {
    const { workspace, ctx } = sandbox()
    await writeFile(join(workspace, 'n.md'), '# Title\r\nhello\r\n')
    await writeFile(join(workspace, 'd.csv'), 'a,b\n1,2\n')
    await writeFile(
      join(workspace, 'big.txt'),
      Array.from({ length: 400 }, (_, i) => `row ${i} ${'.'.repeat(40)}`).join('\n'),
    )
    expect((await tool.run({ path: 'n.md' }, ctx())).content).toContain('# Title\nhello')
    expect((await tool.run({ path: 'd.csv' }, ctx())).content).toContain('a,b\n1,2')
    const big = await tool.run({ path: 'big.txt', startPage: 2, endPage: 2 }, ctx())
    expect(big.content).toContain('--- section 2 ---')
    expect(big.content).toMatch(/sections? 1 \(?|section 1:/)
  })

  it('handles empty, unsupported, missing and corrupt files', async () => {
    const { workspace, ctx } = sandbox()
    await writeFile(join(workspace, 'e.txt'), '')
    await writeFile(join(workspace, 'x.exe'), 'MZ')
    await writeFile(join(workspace, 'bad.pdf'), 'not a pdf')
    expect((await tool.run({ path: 'e.txt' }, ctx())).content).toContain('no extractable text')
    expect(await tool.run({ path: 'x.exe' }, ctx())).toMatchObject({
      ok: false,
      error: { code: 'unsupported' },
    })
    expect(await tool.run({ path: 'nope.pdf' }, ctx())).toMatchObject({
      ok: false,
      error: { code: 'tool_failed' },
    })
    expect(await tool.run({ path: 'bad.pdf' }, ctx())).toMatchObject({
      ok: false,
      error: { code: 'tool_failed' },
    })
    expect(await tool.run({ path: '.' }, ctx())).toMatchObject({
      ok: false,
      error: { code: 'validation' },
    })
  })
})

describe('chunkText', () => {
  it('breaks on line ends near the size', () => {
    expect(chunkText('aaaa\nbbbb\ncccc', 9)).toEqual(['aaaa\nbbbb', 'cccc'])
    expect(chunkText('   \n', 9)).toEqual([])
  })
})
