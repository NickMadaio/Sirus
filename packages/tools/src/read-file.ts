import { readFile, stat } from 'node:fs/promises'
import { z } from 'zod'
import { defineTool, toolError, toolOk } from '@sirus/contracts'
import { errnoCode, resolveInCwd } from './context.js'

const DEFAULT_MAX_BYTES = 60_000
const HARD_MAX_FILE_BYTES = 20_000_000
const BINARY_SNIFF_BYTES = 8_000

export const ReadFileInput = z.strictObject({
  path: z.string().min(1).describe('File path, absolute or relative to the working folder'),
  offset: z.number().int().min(1).optional().describe('First line to read (1-based)'),
  limit: z.number().int().min(1).optional().describe('Number of lines to read'),
  maxBytes: z.number().int().min(100).max(1_000_000).optional().describe('Output size cap'),
})

export function looksBinary(bytes: Uint8Array): boolean {
  return bytes.subarray(0, BINARY_SNIFF_BYTES).includes(0)
}

interface Slice {
  readonly text: string
  readonly from: number
  readonly to: number
  readonly total: number
}

function sliceLines(
  lines: readonly string[],
  offset: number,
  limit: number | undefined,
  maxBytes: number,
): Slice {
  const picked: string[] = []
  let bytes = 0
  let index = offset - 1
  const end = limit === undefined ? lines.length : Math.min(lines.length, offset - 1 + limit)
  for (; index < end; index += 1) {
    const numbered = `${index + 1}\t${lines[index] ?? ''}`
    bytes += Buffer.byteLength(numbered) + 1
    if (bytes > maxBytes && picked.length > 0) break
    picked.push(numbered)
  }
  return {
    text: picked.join('\n'),
    from: offset,
    to: offset - 1 + picked.length,
    total: lines.length,
  }
}

export function createReadFileTool() {
  return defineTool({
    name: 'read_file',
    description: 'Read a text file with line numbers. Use offset and limit for big files.',
    inputSchema: ReadFileInput,
    tier: 'auto',
    sideEffects: 'none',
    async run(input, ctx) {
      const path = resolveInCwd(ctx, input.path)
      try {
        const info = await stat(path)
        if (info.isDirectory())
          return toolError('validation', `${input.path} is a folder; use list_dir.`)
        if (info.size > HARD_MAX_FILE_BYTES) {
          return toolError(
            'validation',
            `${input.path} is too large (${info.size} bytes); use search_files.`,
          )
        }
        const bytes = await readFile(path)
        if (looksBinary(bytes)) {
          return toolError(
            'unsupported',
            `${input.path} looks binary; for PDF or DOCX use read_document.`,
          )
        }
        const lines = bytes.toString('utf8').split('\n')
        if (lines[lines.length - 1] === '') lines.pop()
        const offset = input.offset ?? 1
        if (lines.length > 0 && offset > lines.length) {
          return toolError(
            'validation',
            `offset ${offset} is past the end (${lines.length} lines).`,
          )
        }
        const slice = sliceLines(lines, offset, input.limit, input.maxBytes ?? DEFAULT_MAX_BYTES)
        const more = slice.to < slice.total
        const note = more
          ? `\n[showing lines ${slice.from}-${slice.to} of ${slice.total}; use offset=${slice.to + 1} to continue]`
          : ''
        const body = slice.text === '' ? '[empty file]' : slice.text
        return toolOk(`${body}${note}`, {
          untrusted: true,
          data: { path, lines: slice.total, from: slice.from, to: slice.to },
        })
      } catch (error) {
        if (errnoCode(error) === 'ENOENT')
          return toolError('tool_failed', `${input.path} does not exist.`)
        throw error
      }
    },
  })
}
