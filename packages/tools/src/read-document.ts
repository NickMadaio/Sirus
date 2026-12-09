import { readFile, stat } from 'node:fs/promises'
import { basename, extname } from 'node:path'
import { z } from 'zod'
import { defineTool, toolError, toolOk, type ToolResult } from '@sirus/contracts'
import { errnoCode, resolveInCwd } from './context.js'
import { renderExcerpt } from './doc-render.js'
import { docxUnits, pdfUnits, textUnits, type DocUnits } from './doc-units.js'

const DEFAULT_MAX_CHARS = 12_000
const MAX_FILE_BYTES = 50_000_000
const TEXT_EXTENSIONS: ReadonlySet<string> = new Set([
  '.txt',
  '.md',
  '.markdown',
  '.csv',
  '.tsv',
  '.log',
])

export const ReadDocumentInput = z.strictObject({
  path: z.string().min(1),
  startPage: z.number().int().min(1).optional().describe('First page (PDF) or section'),
  endPage: z.number().int().min(1).optional().describe('Last page (PDF) or section'),
  maxChars: z
    .number()
    .int()
    .min(500)
    .max(100_000)
    .optional()
    .describe('Text budget (default 12000)'),
})

async function loadUnits(path: string): Promise<DocUnits | undefined> {
  const extension = extname(path).toLowerCase()
  if (extension === '.pdf') return pdfUnits(await readFile(path))
  if (extension === '.docx') return docxUnits(await readFile(path))
  if (TEXT_EXTENSIONS.has(extension)) return textUnits(await readFile(path, 'utf8'))
  return undefined
}

/** A budgeted excerpt of a PDF, DOCX or text file, with a table of contents. */
export function createReadDocumentTool() {
  return defineTool({
    name: 'read_document',
    description: 'Read a PDF, DOCX, txt, md or csv file as text, with contents and a page range.',
    inputSchema: ReadDocumentInput,
    tier: 'auto',
    sideEffects: 'none',
    async run(input, ctx): Promise<ToolResult<{ pages: number; truncated: boolean }>> {
      const path = resolveInCwd(ctx, input.path)
      try {
        const info = await stat(path)
        if (!info.isFile()) return toolError('validation', `${input.path} is not a file.`)
        if (info.size > MAX_FILE_BYTES)
          return toolError('validation', `${input.path} is too large to read.`)
        const doc = await loadUnits(path)
        if (doc === undefined) {
          return toolError(
            'unsupported',
            `Cannot read ${extname(path) || 'this'} files; use read_file for source code.`,
          )
        }
        const total = doc.units.length
        const start = input.startPage ?? 1
        if (total === 0)
          return toolOk(`${basename(path)} has no extractable text.`, { untrusted: true })
        if (start > total)
          return toolError('validation', `startPage ${start} is past the end (${total}).`)
        const excerpt = renderExcerpt({
          name: basename(path),
          doc,
          start,
          end: input.endPage ?? total,
          maxChars: input.maxChars ?? DEFAULT_MAX_CHARS,
        })
        return toolOk(excerpt.text, {
          untrusted: true,
          data: { pages: total, truncated: excerpt.truncated },
        })
      } catch (error) {
        if (errnoCode(error) === 'ENOENT')
          return toolError('tool_failed', `${input.path} does not exist.`)
        return toolError(
          'tool_failed',
          `Could not read ${input.path}: ${error instanceof Error ? error.message : String(error)}`,
        )
      }
    },
  })
}
